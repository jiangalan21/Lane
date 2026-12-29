import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as cognito from 'aws-cdk-lib/aws-cognito';
import { HttpUserPoolAuthorizer } from 'aws-cdk-lib/aws-apigatewayv2-authorizers';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as ssm from 'aws-cdk-lib/aws-ssm';
import * as scheduler from 'aws-cdk-lib/aws-scheduler';
import * as budgets from 'aws-cdk-lib/aws-budgets';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cwActions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as schedulerTargets from 'aws-cdk-lib/aws-scheduler-targets';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.join(here, '..', '..', 'backend');
const backendSrc = path.join(backendDir, 'src');
const siteDist = path.join(here, '..', '..', 'dist');
/** The only repo and branch allowed to deploy from GitHub Actions. */
const GITHUB_REPO = 'jiangalan21/Lane';
const DEPLOY_BRANCH = 'main';
/**
 * GitHub's immutable IDs for that owner and repo. Since July 2026, repos that
 * are new, renamed or transferred get OIDC subjects with the IDs added
 * (`repo:owner@<ownerId>/name@<repoId>:ref:...`), so a deleted repo's name
 * can't be re-created by someone else to inherit this trust.
 * Look them up with: gh api repos/jiangalan21/Lane --jq '.owner.id, .id'
 */
const GITHUB_OWNER_ID = '146396165';
const GITHUB_REPO_ID = '1464718010';
/** OIDC `sub` values allowed to deploy: the ID-based form and the older name-only form. */
function githubSubjects(): string[] {
  const [owner, name] = GITHUB_REPO.split('/');
  const ref = `ref:refs/heads/${DEPLOY_BRANCH}`;
  return [
    `repo:${owner}@${GITHUB_OWNER_ID}/${name}@${GITHUB_REPO_ID}:${ref}`,
    `repo:${GITHUB_REPO}:${ref}`,
  ];
}
/** Monthly spend (USD) that triggers a budget alert. */
const MONTHLY_BUDGET = 5;

export class LaneStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // Entries: one table, keyed so "my entries, newest first" is a single query.
    // Provisioned mode keeps it inside the always-free tier (on-demand is not).
    const entries = new dynamodb.Table(this, 'EntriesTable', {
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PROVISIONED,
      // 20 + the index's 5 = the 25 read and 25 write units that are always free.
      readCapacity: 20,
      writeCapacity: 20,
      // Diary data: keep the table even if the stack is destroyed.
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // A sparse index: only push subscriptions have GSI1PK, so this index holds
    // just them, and the hourly sender reads it without touching any entry.
    entries.addGlobalSecondaryIndex({
      indexName: 'GSI1',
      partitionKey: { name: 'GSI1PK', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'GSI1SK', type: dynamodb.AttributeType.STRING },
      readCapacity: 5,
      writeCapacity: 5,
    });

    const fn = (
      id: string,
      entry: string,
      extraEnv: Record<string, string> = {},
      timeout = cdk.Duration.seconds(10),
    ) =>
      new NodejsFunction(this, id, {
        entry: path.join(backendSrc, entry),
        runtime: lambda.Runtime.NODEJS_22_X,
        architecture: lambda.Architecture.ARM_64,
        memorySize: 256,
        timeout,
        projectRoot: backendDir,
        depsLockFilePath: path.join(backendDir, 'package-lock.json'),
        environment: extraEnv,
        logGroup: new logs.LogGroup(this, `${id}Logs`, {
          retention: logs.RetentionDays.ONE_WEEK,
          removalPolicy: cdk.RemovalPolicy.DESTROY,
        }),
        bundling: {
          minify: true,
          sourceMap: true,
          // Bundle our own AWS SDK instead of using the copy in the Lambda
          // runtime: the runtime's version can lag, and it may not include
          // the S3 presigning packages.
          externalModules: [],
        },
      });

    const hello = fn('HelloFn', 'hello.ts');

    // Photos and videos: a private bucket. Nobody can read it directly; the
    // API hands out short-lived signed links per file instead.
    const media = new s3.Bucket(this, 'MediaBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      // Deleting a file keeps the old version for 30 days, so a mistaken
      // delete can be undone from the console.
      versioned: true,
      lifecycleRules: [
        {
          id: 'expire-unsaved-uploads',
          // Uploads start tagged state=pending; saving an entry clears it.
          // Files from an entry you never saved are deleted after a day.
          tagFilters: { state: 'pending' },
          expiration: cdk.Duration.days(1),
        },
        {
          id: 'expire-old-versions',
          noncurrentVersionExpiration: cdk.Duration.days(30),
          expiredObjectDeleteMarker: true,
          abortIncompleteMultipartUploadAfter: cdk.Duration.days(1),
        },
      ],
      // Your photos are user data: keep them even if the stack is destroyed.
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // Who you are comes from the verified Cognito token, never the request.
    const entryEnv = { TABLE_NAME: entries.tableName, MEDIA_BUCKET: media.bucketName };

    // Sign-in: a Cognito user pool. Anyone can sign up with an email address;
    // Cognito emails a 6-digit code to prove it's theirs before they can sign in.
    const userPool = new cognito.UserPool(this, 'UserPool', {
      userPoolName: 'lane-users',
      selfSignUpEnabled: true,
      userVerification: {
        emailStyle: cognito.VerificationEmailStyle.CODE,
        emailSubject: 'Your Lane code',
        emailBody: 'Welcome to Lane. Your code is {####}',
      },
      signInAliases: { email: true },
      autoVerify: { email: true },
      standardAttributes: { email: { required: true, mutable: true } },
      passwordPolicy: {
        minLength: 10,
        requireLowercase: true,
        requireUppercase: true,
        requireDigits: true,
        requireSymbols: false,
        tempPasswordValidity: cdk.Duration.days(7),
      },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      featurePlan: cognito.FeaturePlan.ESSENTIALS,
      // Accounts are user data: keep the pool if the stack is destroyed.
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // A public client (no secret: it runs in a browser). Access tokens last an
    // hour; the refresh token keeps you signed in for 30 days.
    const userPoolClient = userPool.addClient('WebClient', {
      authFlows: { userPassword: true },
      generateSecret: false,
      preventUserExistenceErrors: true,
      accessTokenValidity: cdk.Duration.hours(1),
      idTokenValidity: cdk.Duration.hours(1),
      refreshTokenValidity: cdk.Duration.days(30),
      enableTokenRevocation: true,
    });

    // API Gateway checks every request's token signature, expiry and client
    // before any Lambda runs. No valid token, no invocation: 401.
    const authorizer = new HttpUserPoolAuthorizer('CognitoAuthorizer', userPool, {
      userPoolClients: [userPoolClient],
    });

    // One function per route, each allowed exactly one table action.
    const createEntry = fn('CreateEntryFn', 'entries/create.ts', entryEnv);
    const listEntries = fn('ListEntriesFn', 'entries/list.ts', entryEnv);
    const getEntry = fn('GetEntryFn', 'entries/get.ts', entryEnv);
    const updateEntry = fn('UpdateEntryFn', 'entries/update.ts', entryEnv);
    const deleteEntry = fn('DeleteEntryFn', 'entries/delete.ts', entryEnv);

    entries.grant(createEntry, 'dynamodb:PutItem');
    entries.grant(listEntries, 'dynamodb:Query');
    entries.grant(getEntry, 'dynamodb:GetItem');
    entries.grant(updateEntry, 'dynamodb:UpdateItem');
    entries.grant(deleteEntry, 'dynamodb:DeleteItem');

    // Uploads: hands out presigned POST forms; the browser sends the file
    // straight to S3.
    const createUpload = fn('CreateUploadFn', 'uploads/create.ts', { MEDIA_BUCKET: media.bucketName });

    // S3 permissions, each limited to the users/ folder. A presigned link
    // only works if the function that signed it is allowed the action.
    const allowMedia = (handler: NodejsFunction, ...actions: string[]) =>
      handler.addToRolePolicy(
        new iam.PolicyStatement({ actions, resources: [media.arnForObjects('users/*')] }),
      );
    allowMedia(createUpload, 's3:PutObject', 's3:PutObjectTagging'); // signs uploads (with the pending tag)
    allowMedia(createEntry, 's3:PutObjectTagging', 's3:GetObject'); // claims uploads, signs read links
    // Without ListBucket, S3 hides whether a key exists and answers a missing
    // upload with AccessDenied instead of NoSuchKey. Let it tell the difference,
    // but only inside users/.
    createEntry.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['s3:ListBucket'],
        resources: [media.bucketArn],
        conditions: { StringLike: { 's3:prefix': ['users/*'] } },
      }),
    );
    allowMedia(listEntries, 's3:GetObject');
    allowMedia(getEntry, 's3:GetObject');
    allowMedia(updateEntry, 's3:GetObject');
    allowMedia(deleteEntry, 's3:DeleteObject');

    // Push prompts. The VAPID key pair is made once on your PC and kept in
    // SSM Parameter Store (see infra/README.md): the public key is plain
    // config, the private key a SecureString that never appears in code,
    // templates or the console output. Lambdas read it at run time.
    const vapidPublicKey = ssm.StringParameter.valueForStringParameter(this, '/lane/vapid/public');
    const vapidPrivateParam = '/lane/vapid/private';
    const allowVapidKey = (handler: NodejsFunction) =>
      handler.addToRolePolicy(
        new iam.PolicyStatement({
          actions: ['ssm:GetParameter'],
          resources: [
            cdk.Stack.of(this).formatArn({ service: 'ssm', resource: 'parameter', resourceName: vapidPrivateParam.slice(1) }),
          ],
        }),
      );

    // Website: a private bucket served only through CloudFront (HTTPS, cached
    // at the edge). Origin Access Control lets CloudFront read the bucket;
    // nothing else can.
    const siteBucket = new s3.Bucket(this, 'SiteBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    const site = new cloudfront.Distribution(this, 'SiteDistribution', {
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
      },
      defaultRootObject: 'index.html',
      // Single-page app: unknown paths like /post/123 serve index.html and
      // React Router takes over. (S3 answers 403 for missing keys via OAC.)
      errorResponses: [403, 404].map((httpStatus) => ({
        httpStatus,
        responseHttpStatus: 200,
        responsePagePath: '/index.html',
        ttl: cdk.Duration.seconds(0),
      })),
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100, // North America + Europe edges
    });
    const siteUrl = `https://${site.distributionDomainName}`;

    const pushEnv = {
      TABLE_NAME: entries.tableName,
      VAPID_PUBLIC_KEY: vapidPublicKey,
      VAPID_PRIVATE_KEY_PARAM: vapidPrivateParam,
      // Push services want a way to reach the sender; the site URL is enough.
      VAPID_SUBJECT: siteUrl,
    };
    // Alerts and feedback go to one topic; your email subscribes once (README).
    const alerts = new sns.Topic(this, 'AlertsTopic', { displayName: 'Lane alerts' });

    const subscribePush = fn('SubscribePushFn', 'push/subscribe.ts', { TABLE_NAME: entries.tableName });
    const unsubscribePush = fn('UnsubscribePushFn', 'push/unsubscribe.ts', { TABLE_NAME: entries.tableName });
    const sendPrompts = fn('SendPromptsFn', 'push/send-prompts.ts', pushEnv, cdk.Duration.minutes(5));

    // Feedback from the Profile page: saved under PK = FEEDBACK and emailed to you.
    const createFeedback = fn('CreateFeedbackFn', 'feedback/create.ts', {
      TABLE_NAME: entries.tableName,
      FEEDBACK_TOPIC_ARN: alerts.topicArn,
    });
    entries.grant(createFeedback, 'dynamodb:PutItem');
    alerts.grantPublish(createFeedback);

    // Delete my account: the caller's items, every version of their files,
    // then their Cognito user. Scoped to their own data by the token's sub.
    const deleteAccount = fn(
      'DeleteAccountFn',
      'account/delete.ts',
      { ...entryEnv, USER_POOL_ID: userPool.userPoolId },
      cdk.Duration.seconds(60),
    );
    entries.grant(deleteAccount, 'dynamodb:Query', 'dynamodb:BatchWriteItem');
    deleteAccount.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['s3:ListBucketVersions'],
        resources: [media.bucketArn],
        conditions: { StringLike: { 's3:prefix': ['users/*'] } },
      }),
    );
    deleteAccount.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['s3:DeleteObject', 's3:DeleteObjectVersion'],
        resources: [media.arnForObjects('users/*')],
      }),
    );
    deleteAccount.addToRolePolicy(
      new iam.PolicyStatement({ actions: ['cognito-idp:AdminDeleteUser'], resources: [userPool.userPoolArn] }),
    );

    entries.grant(subscribePush, 'dynamodb:UpdateItem');
    entries.grant(unsubscribePush, 'dynamodb:DeleteItem');
    entries.grant(sendPrompts, 'dynamodb:Query', 'dynamodb:UpdateItem', 'dynamodb:DeleteItem');
    allowVapidKey(sendPrompts);

    // Every hour, EventBridge Scheduler invokes the sender. Each subscription
    // gets one prompt a day at a random hour between 9:00 and 21:00 local.
    new scheduler.Schedule(this, 'HourlyPrompts', {
      description: 'Lane: send today\'s journaling prompt to subscriptions whose random hour has come',
      schedule: scheduler.ScheduleExpression.cron({ minute: '7' }),
      target: new schedulerTargets.LambdaInvoke(sendPrompts, { retryAttempts: 0 }),
    });
    const appOrigins = ['http://localhost:5173', 'http://localhost:4173', siteUrl];

    // The browser uploads to S3 from the site's origin, so S3 has to allow it.
    media.addCorsRule({
      allowedOrigins: appOrigins,
      allowedMethods: [s3.HttpMethods.POST, s3.HttpMethods.GET, s3.HttpMethods.HEAD],
      allowedHeaders: ['*'],
      maxAge: 3000,
    });

    const api = new apigwv2.HttpApi(this, 'LaneApi', {
      apiName: 'lane-api',
      corsPreflight: {
        allowOrigins: appOrigins,
        allowMethods: [apigwv2.CorsHttpMethod.ANY],
        allowHeaders: ['content-type', 'authorization'],
      },
    });

    const route = (
      p: string,
      method: apigwv2.HttpMethod,
      handler: NodejsFunction,
      { open = false }: { open?: boolean } = {},
    ) =>
      api.addRoutes({
        path: p,
        methods: [method],
        integration: new HttpLambdaIntegration(`${handler.node.id}Integration`, handler),
        authorizer: open ? undefined : authorizer,
      });

    // /hello stays public as a health check; every entry route needs sign-in.
    route('/hello', apigwv2.HttpMethod.GET, hello, { open: true });
    route('/entries', apigwv2.HttpMethod.POST, createEntry);
    route('/entries', apigwv2.HttpMethod.GET, listEntries);
    route('/entries/{id}', apigwv2.HttpMethod.GET, getEntry);
    route('/entries/{id}', apigwv2.HttpMethod.PUT, updateEntry);
    route('/entries/{id}', apigwv2.HttpMethod.DELETE, deleteEntry);
    route('/uploads', apigwv2.HttpMethod.POST, createUpload);
    route('/push/subscriptions', apigwv2.HttpMethod.POST, subscribePush);
    route('/push/subscriptions', apigwv2.HttpMethod.DELETE, unsubscribePush);
    route('/feedback', apigwv2.HttpMethod.POST, createFeedback);
    route('/account', apigwv2.HttpMethod.DELETE, deleteAccount);

    // Cap traffic so a bug or an abusive client can't run up the bill.
    const stage = api.defaultStage?.node.defaultChild as apigwv2.CfnStage;
    // 50/s is roomy for a launch-day spike and still caps a runaway bill.
    stage.defaultRouteSettings = { throttlingRateLimit: 50, throttlingBurstLimit: 100 };

    // Upload the built site (run `npm run build` in the repo root first).
    // Only assets/ has content-hashed names, so only it is cached for a year.
    // Everything else (index.html, config.json, sw.js, the manifest, icons)
    // keeps its name across versions, so it must always be revalidated.
    // A service worker stuck in a year-long cache could never be updated.
    if (fs.existsSync(path.join(siteDist, 'index.html'))) {
      new s3deploy.BucketDeployment(this, 'DeploySiteAssets', {
        destinationBucket: siteBucket,
        destinationKeyPrefix: 'assets/',
        sources: [s3deploy.Source.asset(path.join(siteDist, 'assets'))],
        cacheControl: [s3deploy.CacheControl.fromString('public, max-age=31536000, immutable')],
        prune: false,
      });
      new s3deploy.BucketDeployment(this, 'DeploySiteEntry', {
        destinationBucket: siteBucket,
        sources: [
          s3deploy.Source.asset(siteDist, { exclude: ['assets', 'assets/*'] }),
          // The app reads the API URL from here, so one build fits any deploy.
          s3deploy.Source.jsonData('config.json', {
            apiUrl: api.apiEndpoint,
            region: this.region,
            userPoolId: userPool.userPoolId,
            userPoolClientId: userPoolClient.userPoolClientId,
            vapidPublicKey,
          }),
        ],
        cacheControl: [s3deploy.CacheControl.noCache()],
        prune: false,
        distribution: site,
        // One wildcard counts as one path (the first 1,000 a month are free).
        distributionPaths: ['/*'],
      });
    } else {
      cdk.Annotations.of(this).addWarning(
        'No dist/ build found: run `npm run build` in the repo root to deploy the website.',
      );
    }

    // ---- Alerts: one topic for alarms and the budget. Subscribe your email to
    // it once from your PC (see the README), so the address never lands in
    // this public repo. CloudFormation leaves subscriptions it didn't make alone.
    alerts.addToResourcePolicy(
      new iam.PolicyStatement({
        principals: [new iam.ServicePrincipal('budgets.amazonaws.com')],
        actions: ['sns:Publish'],
        resources: [alerts.topicArn],
        conditions: { StringEquals: { 'aws:SourceAccount': this.account } },
      }),
    );
    const alarm = (id: string, metric: cloudwatch.IMetric, description: string) => {
      const a = new cloudwatch.Alarm(this, id, {
        metric,
        threshold: 1,
        evaluationPeriods: 1,
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
        // No data means nothing ran, which is healthy for a quiet diary.
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
        alarmDescription: description,
      });
      a.addAlarmAction(new cwActions.SnsAction(alerts));
      a.addOkAction(new cwActions.SnsAction(alerts));
    };
    const fiveMinutes = cdk.Duration.minutes(5);
    // Three alarms stay inside CloudWatch's 10 free ones. The Lambda metrics
    // are account-wide (no function dimension), which in a Lane-only account
    // means "any Lane function".
    alarm(
      'LambdaErrorsAlarm',
      new cloudwatch.Metric({ namespace: 'AWS/Lambda', metricName: 'Errors', statistic: 'Sum', period: fiveMinutes }),
      'A Lane Lambda threw an error. Check its CloudWatch logs.',
    );
    alarm(
      'LambdaThrottlesAlarm',
      new cloudwatch.Metric({ namespace: 'AWS/Lambda', metricName: 'Throttles', statistic: 'Sum', period: fiveMinutes }),
      'Lambda turned requests away: the account hit its concurrency limit.',
    );
    alarm(
      'Api5xxAlarm',
      api.metricServerError({ statistic: 'Sum', period: fiveMinutes }),
      'The API returned a 5xx (a server error, not a bad request).',
    );

    // A monthly cost budget: alert at 80% of real spend, and when the
    // forecast says the month will go over.
    new budgets.CfnBudget(this, 'MonthlyBudget', {
      budget: {
        budgetName: 'lane-monthly',
        budgetType: 'COST',
        timeUnit: 'MONTHLY',
        budgetLimit: { amount: MONTHLY_BUDGET, unit: 'USD' },
      },
      notificationsWithSubscribers: [
        { type: 'ACTUAL', threshold: 80 },
        { type: 'FORECASTED', threshold: 100 },
      ].map(({ type, threshold }) => ({
        notification: {
          notificationType: type,
          comparisonOperator: 'GREATER_THAN',
          threshold,
          thresholdType: 'PERCENTAGE',
        },
        subscribers: [{ subscriptionType: 'SNS', address: alerts.topicArn }],
      })),
    });

    // ---- Deploys from GitHub Actions, with no AWS keys stored in GitHub.
    // GitHub signs a short-lived OIDC token for each workflow run; AWS trusts
    // that token only for pushes to main of this repo, and swaps it for
    // temporary credentials of this role. The role can do one thing: assume
    // the roles `cdk bootstrap` made, exactly what `cdk deploy` on your PC uses.
    const github = new iam.OidcProviderNative(this, 'GitHubOidc', {
      url: 'https://token.actions.githubusercontent.com',
      clientIds: ['sts.amazonaws.com'],
    });
    const deployRole = new iam.Role(this, 'GitHubDeployRole', {
      roleName: 'lane-github-deploy',
      description: `Deploys LaneStack from ${GITHUB_REPO}@${DEPLOY_BRANCH}`,
      maxSessionDuration: cdk.Duration.hours(1),
      assumedBy: new iam.WebIdentityPrincipal(github.oidcProviderArn, {
        StringEquals: {
          'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
          // Either subject format, both pinned to this repo's main branch.
          'token.actions.githubusercontent.com:sub': githubSubjects(),
        },
      }),
    });
    deployRole.addToPolicy(
      new iam.PolicyStatement({
        actions: ['sts:AssumeRole'],
        resources: [`arn:aws:iam::${this.account}:role/cdk-hnb659fds-*-${this.account}-${this.region}`],
      }),
    );

    new cdk.CfnOutput(this, 'SiteUrl', { value: siteUrl });
    new cdk.CfnOutput(this, 'ApiUrl', { value: api.apiEndpoint });
    new cdk.CfnOutput(this, 'EntriesTableName', { value: entries.tableName });
    new cdk.CfnOutput(this, 'MediaBucketName', { value: media.bucketName });
    new cdk.CfnOutput(this, 'UserPoolId', { value: userPool.userPoolId });
    new cdk.CfnOutput(this, 'UserPoolClientId', { value: userPoolClient.userPoolClientId });
    new cdk.CfnOutput(this, 'AlertsTopicArn', { value: alerts.topicArn });
    new cdk.CfnOutput(this, 'GitHubDeployRoleArn', { value: deployRole.roleArn });
  }
}
