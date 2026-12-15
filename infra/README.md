# Lane infrastructure (AWS CDK)

Everything Lane runs on in AWS is defined here, in TypeScript. Lambda code lives in [`../backend`](../backend).

Region: `us-east-2` (Ohio), the Region your AWS project was created in.

## What's deployed today

| Piece | What it is |
| --- | --- |
| `HelloFn` | A Node 22 Lambda (arm64, 128 MB) that returns a JSON greeting |
| `LaneApi` | An API Gateway HTTP API with `GET /hello` routed to `HelloFn` |
| `ApiUrl` output | The public base URL of the API |

## One-time setup

1. Install [Node 22](https://nodejs.org/) and the [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html).
2. Sign the CLI in to your AWS project (opens a browser; credentials last 12 hours and renew for up to 90 days):

   ```bash
   aws configure set region us-east-2 --profile lane
   aws login --region us-east-2 --profile lane
   aws sts get-caller-identity --profile lane   # should print your account id
   ```

3. Install dependencies (once per clone):

   ```bash
   cd backend && npm install && cd ..
   cd infra && npm install
   ```

4. Bootstrap CDK in the account (once per account and region):

   ```bash
   npx cdk bootstrap --profile lane
   ```

## Everyday loop

Run these from `infra/`:

```bash
aws login --profile lane          # when your credentials expire
npx cdk diff --profile lane       # see what would change
npx cdk deploy --profile lane     # deploy; prints ApiUrl at the end
npx cdk destroy --profile lane    # tear the stack down
```

Check the deploy worked (on Windows PowerShell use `curl.exe`):

```bash
curl <ApiUrl>/hello
# {"message":"Hello from Lane","requestId":"...","time":"..."}
```

## Cost guardrails

Lambda and API Gateway at this scale sit inside the free tier. Before your first deploy, set a $1 zero-spend budget (credits excluded) and a $5 monthly budget in AWS Billing. Log groups keep 7 days of logs and are deleted with the stack.
