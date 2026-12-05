#!/usr/bin/env node
/**
 * Publishes the contractor CloudFront viewer-request rewrite.
 * It does not replace a different viewer-request function that is already attached.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const FUNCTION_NAME = 'buildmyhouse-contractor-spa-rewrites';
const distributionId = process.env.AWS_CLOUDFRONT_CONTRACTOR_ID;
const region = process.env.AWS_REGION || 'eu-north-1';

if (!distributionId) {
  console.log('[cf-contractor] Skipped: AWS_CLOUDFRONT_CONTRACTOR_ID not set');
  process.exit(0);
}

const functionPath = path.resolve(process.cwd(), 'cloudfront/viewer-redirects.js');

function aws(args) {
  return execFileSync('aws', [...args, '--region', region], { encoding: 'utf8' }).trim();
}

function awsJson(args) {
  return JSON.parse(aws(args));
}

let etag;
try {
  const existing = awsJson(['cloudfront', 'describe-function', '--name', FUNCTION_NAME]);
  etag = existing.ETag;
  const updated = awsJson([
    'cloudfront', 'update-function', '--name', FUNCTION_NAME, '--if-match', etag,
    '--function-config', 'Comment=Contractor clean URL and job chat rewrites,Runtime=cloudfront-js-2.0',
    '--function-code', `fileb://${functionPath}`,
  ]);
  etag = updated.ETag;
} catch {
  const created = awsJson([
    'cloudfront', 'create-function', '--name', FUNCTION_NAME,
    '--function-config', 'Comment=Contractor clean URL and job chat rewrites,Runtime=cloudfront-js-2.0',
    '--function-code', `fileb://${functionPath}`,
  ]);
  etag = created.ETag;
}

const published = awsJson(['cloudfront', 'publish-function', '--name', FUNCTION_NAME, '--if-match', etag]);
const functionArn = published.FunctionSummary?.FunctionMetadata?.FunctionARN;
if (!functionArn) throw new Error('[cf-contractor] publish-function did not return FunctionARN');

const distConfig = awsJson(['cloudfront', 'get-distribution-config', '--id', distributionId]);
const config = distConfig.DistributionConfig;
const current = config.DefaultCacheBehavior?.FunctionAssociations?.Items || [];
const existingViewer = current.find((item) => item.EventType === 'viewer-request');
if (existingViewer && !String(existingViewer.FunctionARN).includes(FUNCTION_NAME)) {
  console.log(`[cf-contractor] Left the existing viewer-request function in place: ${existingViewer.FunctionARN}`);
  console.log(`[cf-contractor] Published ${functionArn} without attaching it.`);
  process.exit(0);
}

config.DefaultCacheBehavior.FunctionAssociations = {
  Quantity: current.filter((item) => item.EventType !== 'viewer-request').length + 1,
  Items: [
    ...current.filter((item) => item.EventType !== 'viewer-request'),
    { EventType: 'viewer-request', FunctionARN: functionArn },
  ],
};

const configPath = path.join(process.cwd(), '.cf-distribution-config.json');
fs.writeFileSync(configPath, JSON.stringify(config));
aws(['cloudfront', 'update-distribution', '--id', distributionId, '--if-match', distConfig.ETag, '--distribution-config', `file://${configPath}`]);
fs.unlinkSync(configPath);
console.log(`[cf-contractor] Attached ${functionArn} to ${distributionId}`);
