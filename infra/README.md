# Lane infrastructure (AWS CDK)

Everything Lane runs on in AWS is defined here, in TypeScript. Lambda code lives in [`../backend`](../backend).

Region: `us-east-2` (Ohio), the Region your AWS project was created in.

## What's deployed today

| Piece | What it is |
| --- | --- |
| `EntriesTable` | DynamoDB table, `PK = USER#<userId>`, `SK = ENTRY#<ulid>`, provisioned at 5 read / 5 write units (always free). Kept if the stack is destroyed |
| Entry Lambdas | One Node 22 function per route, each allowed exactly one table action |
| `HelloFn` | The Day 1 test function |
| `UserPool` + `WebClient` | Cognito sign-in by email. Self sign-up is off, so only accounts you create can sign in. Kept if the stack is destroyed |
| `CognitoAuthorizer` | JWT authorizer on every `/entries` route: API Gateway rejects a missing, expired or forged token with `401` before any Lambda runs |
| `LaneApi` | API Gateway HTTP API, throttled to 10 requests/second |
| `SiteBucket` + `SiteDistribution` | The built React app in a private S3 bucket, served over HTTPS by CloudFront (`SiteUrl` output). Unknown paths fall back to `index.html` so links like `/post/<id>` work |
| `MediaBucket` | Private S3 bucket for photos and videos, under `users/<sub>/<mediaId>/`. Versioned (deleted files are kept 30 days), unsaved uploads deleted after a day. Kept if the stack is destroyed |
| `CreateUploadFn` | Hands out presigned POST forms so the browser uploads straight to S3 |
| `config.json` | Written next to `index.html` on every deploy with the live `ApiUrl`, so the app always calls the right API |

### Routes

| Route | Lambda | Permissions | Success |
| --- | --- | --- | --- |
| `POST /uploads` | `CreateUploadFn` | S3 `PutObject`, `PutObjectTagging` | `201` + `{ id, type, original, thumb }` presigned forms |
| `POST /entries` | `CreateEntryFn` | `PutItem`, S3 `PutObjectTagging`, `GetObject` | `201` + the entry |
| `GET /entries?limit=&cursor=` | `ListEntriesFn` | `Query`, S3 `GetObject` | `200` + `{ entries, nextCursor }`: light summaries (no answers) with a cover thumbnail link, newest first |
| `GET /entries/{id}` | `GetEntryFn` | `GetItem`, S3 `GetObject` | `200` + the full entry with a read link per file |
| `PUT /entries/{id}` | `UpdateEntryFn` | `UpdateItem`, S3 `GetObject` | `200` + the updated entry (send any of `title`, `mood`, `answers`; media can't be changed yet) |
| `DELETE /entries/{id}` | `DeleteEntryFn` | `DeleteItem`, S3 `DeleteObject` | `204`, and the entry's files are deleted |
| `GET /hello` | `HelloFn` | none | `200` |

S3 permissions only cover the `users/*` folder.

An entry looks like:

```json
{
  "id": "01JF3Q8Z5X0000000000000000",
  "title": "Late study session",
  "mood": "tired",
  "answers": { "What made you smile today?": "The library lights" },
  "media": [
    {
      "id": "01JF3Q8Y000000000000000000",
      "type": "image",
      "contentType": "image/jpeg",
      "hasThumb": true,
      "url": "https://<bucket>.s3.us-east-2.amazonaws.com/users/<sub>/01JF.../original?X-Amz-Signature=...",
      "thumbUrl": "https://<bucket>.s3.us-east-2.amazonaws.com/users/<sub>/01JF.../thumb.jpg?X-Amz-Signature=..."
    }
  ],
  "createdAt": "2026-12-16T04:30:00.000Z",
  "updatedAt": "2026-12-16T04:30:00.000Z"
}
```

Each Lambda reads your user id from the verified token's `sub` claim, never from the request, so entries are partitioned per user (`PK = USER#<sub>`). `GET /hello` stays public as a health check.

### How a photo gets saved

1. The app makes a small JPEG thumbnail in the browser (a frame from about a second in, for video).
2. `POST /uploads { contentType, size }` returns two presigned POST forms, for the file and the thumbnail. The key is built from your token's `sub`, so you can only upload into your own folder. The signed policy caps the size (photos 15 MB, videos 100 MB, thumbnails 512 KB), and S3 itself refuses anything bigger.
3. The browser posts each file **straight to S3**. The bytes never touch Lambda or API Gateway.
4. Uploads arrive tagged `state=pending`. `POST /entries` with `media: [{ id, contentType, hasThumb }]` clears the tag (which also proves the file exists) and saves the entry. If you never save, the lifecycle rule deletes the pending files after a day.
5. Reading returns signed `GET` links that last at least an hour. They're signed on the hour, so the same file keeps the same link for an hour and the browser cache keeps working.

## Accounts

Self sign-up is off. Create an account (Cognito emails a temporary password, valid 7 days):

```powershell
aws cognito-idp admin-create-user --profile lane `
  --user-pool-id <UserPoolId> `
  --username you@example.com `
  --user-attributes Name=email,Value=you@example.com Name=email_verified,Value=true
```

Sign in on the site with that email and temporary password, then choose a permanent one (10+ characters, upper and lower case, a number). Sessions last 30 days; **Sign out** is in the menu.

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

Build the website first (from the repo root), so the deploy uploads the latest app:

```powershell
npm.cmd install      # once, or after dependencies change
npm.cmd run build    # writes dist/
```

Then run these from `infra/`:

```bash
aws login --profile lane          # when your credentials expire
npx cdk diff --profile lane       # see what would change
npx cdk deploy --profile lane     # deploy; prints SiteUrl and ApiUrl at the end
npx cdk destroy --profile lane    # tear the stack down
```

## Run the app locally against the live API

Copy `.env.example` to `.env.local`, fill in `VITE_API_URL`, `VITE_USER_POOL_ID` and `VITE_USER_POOL_CLIENT_ID` from the stack outputs, then `npm.cmd run dev` and open http://localhost:5173. Production builds ignore `.env.local`.

## Try the API from PowerShell

Every `/entries` route needs a token. Get one for your account (from the `UserPoolClientId` output), then call each route:

```powershell
$api = "https://xxxx.execute-api.us-east-2.amazonaws.com"
$auth = aws cognito-idp initiate-auth --profile lane --auth-flow USER_PASSWORD_AUTH `
  --client-id <UserPoolClientId> --auth-parameters USERNAME=you@example.com,PASSWORD=<your password> | ConvertFrom-Json
$h = @{ Authorization = "Bearer $($auth.AuthenticationResult.AccessToken)" }

# Without a token: expect 401
Invoke-RestMethod "$api/entries"

# Create
$e = Invoke-RestMethod -Headers $h -Method Post "$api/entries" -ContentType "application/json" `
  -Body '{"title":"First entry","mood":"excited","answers":{"What did you notice?":"It works"}}'
$e

# List (newest first)
Invoke-RestMethod -Headers $h "$api/entries"

# Get one
Invoke-RestMethod -Headers $h "$api/entries/$($e.id)"

# Edit
Invoke-RestMethod -Headers $h -Method Put "$api/entries/$($e.id)" -ContentType "application/json" -Body '{"mood":"calm"}'

# Delete, then confirm it's gone (expect a 404 error)
Invoke-RestMethod -Headers $h -Method Delete "$api/entries/$($e.id)"
Invoke-RestMethod -Headers $h "$api/entries/$($e.id)"
```

`curl.exe "$api/hello"` still works for the Day 1 check.

## Logs and debugging

Each function logs to its own CloudWatch log group, kept for 7 days. To follow one live:

```powershell
aws logs tail /aws/lambda/<function-name> --follow --profile lane
```

Function names are in the Lambda console, or `aws lambda list-functions --profile lane --query "Functions[].FunctionName"`. Unexpected errors are logged in full but return only `{"error":"Internal server error"}` to the caller.

## Backend tests

```bash
cd backend
npm test          # unit tests with a mocked DynamoDB client
npm run typecheck
```

## Cost guardrails

Lambda, API Gateway and a provisioned DynamoDB table at this scale sit inside the free tier. Before your first deploy, set a $1 zero-spend budget (credits excluded) and a $5 monthly budget in AWS Billing. Log groups keep 7 days of logs and are deleted with the stack. S3 storage is about $0.023 per GB-month (5 GB free for the first year on older accounts); a few hundred phone photos is well under $0.10/month. The entries table, user pool and media bucket are **kept** when you run `cdk destroy`, so your data survives; a fresh deploy then creates a new, empty table, and you delete the old one by hand in the DynamoDB console if you no longer need it.
