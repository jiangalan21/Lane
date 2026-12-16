import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import { NodejsFunction } from 'aws-cdk-lib/aws-lambda-nodejs';
import * as logs from 'aws-cdk-lib/aws-logs';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.join(here, '..', '..', 'backend');
const backendSrc = path.join(backendDir, 'src');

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

    const api = new apigwv2.HttpApi(this, 'LaneApi', {
      apiName: 'lane-api',
      corsPreflight: {
        allowOrigins: ['http://localhost:5173'],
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

    new cdk.CfnOutput(this, 'ApiUrl', { value: api.apiEndpoint });
    new cdk.CfnOutput(this, 'EntriesTableName', { value: entries.tableName });
  }
}
