import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.join(here, '..', '..', 'backend');
const backendSrc = path.join(backendDir, 'src');
const siteDist = path.join(here, '..', '..', 'dist');

export class LaneStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // Entries: one table, keyed so "my entries, newest first" is a single query.
    // Provisioned mode keeps it inside the always-free tier (on-demand is not).
    const entries = new dynamodb.Table(this, 'EntriesTable', {
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PROVISIONED,
      readCapacity: 5,
      writeCapacity: 5,
      // Diary data: keep the table even if the stack is destroyed.
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    const fn = (id: string, entry: string, extraEnv: Record<string, string> = {}) =>
      new NodejsFunction(this, id, {
        entry: path.join(backendSrc, entry),
        runtime: lambda.Runtime.NODEJS_22_X,
        architecture: lambda.Architecture.ARM_64,
        memorySize: 256,
        timeout: cdk.Duration.seconds(10),
        projectRoot: backendDir,
        depsLockFilePath: path.join(backendDir, 'package-lock.json'),
        environment: extraEnv,
        logGroup: new logs.LogGroup(this, `${id}Logs`, {
          retention: logs.RetentionDays.ONE_WEEK,
          removalPolicy: cdk.RemovalPolicy.DESTROY,
        }),
        bundling: { minify: true, sourceMap: true },
      });

    const hello = fn('HelloFn', 'hello.ts');

    const entryEnv = {
      TABLE_NAME: entries.tableName,
      // Until sign-in (Day 4), every request acts as this one user.
      DEV_USER_ID: 'dev',
    };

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

    const api = new apigwv2.HttpApi(this, 'LaneApi', {
      apiName: 'lane-api',
      corsPreflight: {
        allowOrigins: ['http://localhost:5173', 'http://localhost:4173', siteUrl],
        allowMethods: [apigwv2.CorsHttpMethod.ANY],
        allowHeaders: ['content-type', 'authorization'],
      },
    });

    const route = (p: string, method: apigwv2.HttpMethod, handler: NodejsFunction) =>
      api.addRoutes({
        path: p,
        methods: [method],
        integration: new HttpLambdaIntegration(`${handler.node.id}Integration`, handler),
      });

    route('/hello', apigwv2.HttpMethod.GET, hello);
    route('/entries', apigwv2.HttpMethod.POST, createEntry);
    route('/entries', apigwv2.HttpMethod.GET, listEntries);
    route('/entries/{id}', apigwv2.HttpMethod.GET, getEntry);
    route('/entries/{id}', apigwv2.HttpMethod.PUT, updateEntry);
    route('/entries/{id}', apigwv2.HttpMethod.DELETE, deleteEntry);

    // Protect against runaway traffic on a public, not-yet-authenticated API.
    const stage = api.defaultStage?.node.defaultChild as apigwv2.CfnStage;
    stage.defaultRouteSettings = { throttlingRateLimit: 10, throttlingBurstLimit: 20 };

    // Upload the built site (run `npm run build` in the repo root first).
    // Hashed files under assets/ never change, so cache them for a year;
    // index.html and config.json must always be fresh.
    if (fs.existsSync(path.join(siteDist, 'index.html'))) {
      new s3deploy.BucketDeployment(this, 'DeploySiteAssets', {
        destinationBucket: siteBucket,
        sources: [s3deploy.Source.asset(siteDist, { exclude: ['index.html'] })],
        cacheControl: [s3deploy.CacheControl.fromString('public, max-age=31536000, immutable')],
        prune: false,
      });
      new s3deploy.BucketDeployment(this, 'DeploySiteEntry', {
        destinationBucket: siteBucket,
        sources: [
          s3deploy.Source.asset(siteDist, { exclude: ['*', '!index.html'] }),
          // The app reads the API URL from here, so one build fits any deploy.
          s3deploy.Source.jsonData('config.json', { apiUrl: api.apiEndpoint }),
        ],
        cacheControl: [s3deploy.CacheControl.noCache()],
        prune: false,
        distribution: site,
        distributionPaths: ['/index.html', '/config.json'],
      });
    } else {
      cdk.Annotations.of(this).addWarning(
        'No dist/ build found: run `npm run build` in the repo root to deploy the website.',
      );
    }

    new cdk.CfnOutput(this, 'SiteUrl', { value: siteUrl });
    new cdk.CfnOutput(this, 'ApiUrl', { value: api.apiEndpoint });
    new cdk.CfnOutput(this, 'EntriesTableName', { value: entries.tableName });
  }
}
