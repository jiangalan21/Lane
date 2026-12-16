#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib';
import { LaneStack } from '../lib/lane-stack.js';

const app = new cdk.App();

new LaneStack(app, 'LaneStack', {
  // Deploy to whatever account your AWS CLI profile points at, in Ohio, where your AWS project lives.
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: 'us-east-2',
  },
});

cdk.Tags.of(app).add('project', 'lane');
