#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { LaneStack } from '../lib/lane-stack.js';

const app = new cdk.App();

new LaneStack(app, 'LaneStack', {
  // Deploy to whatever account your AWS CLI profile points at, in Oregon.
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: 'us-west-2',
  },
});

cdk.Tags.of(app).add('project', 'lane');
