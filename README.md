# 大学3年次編入・微分積分 Discord Bot

毎日7:00（日本時間）に、PortalAIから発行されたAPIキーを使って生成した編入試験対策の微分1問と積分1問をDiscordへ投稿するBotです。それぞれの「解説を見る」ボタンを押すと、押した本人だけに解説が表示されます。「回答を提出」から数式を入力すると自動採点され、個人スコアと提出履歴が保存されます。

## 構成

- Cloudflare Workers: DiscordのInteractions Endpointと定時処理
- Cron Trigger: 毎日 22:00 UTC（翌07:00 JST）に実行
- Workers KV: 問題・解説を90日保存し、同日の重複投稿を抑止
- Cloudflare D1: 個人の提出履歴・正誤・スコアを保存
- Cloudflare Queues: 手動出題と定時出題を非同期生成し、失敗時に自動再試行
- PortalAI / OpenRouter互換 Chat Completions API: 問題・ヒント・解説を構造化生成

DiscordはLaTeXを標準表示しないため、問題の数式をLaTeXからPNGへ変換し、Embed画像として表示します。
解説も2〜6個の手順へ分割し、各手順を短い日本語説明とLaTeX画像で表示します。生成後にはGPT-5による独立した再計算・検算を行います。

## 回答提出とスコア

問題の「回答を提出」ボタンから、本人だけに表示されるモーダルへ回答を入力します。LaTeXではなく、次のような数式形式を使用します。

```text
3*x^2 + 2*x
sin(x)
exp(x)
pi/4
(1+x)/(1-x)
```

`×`、`π`、`x²`、`ln(x)` などの一般的な表記は自動変換します。代入、関数定義、許可されていない記号は実行せず拒否します。不定積分は提出式を微分して被積分関数と比較します。

得点は難易度×100点を基本とし、1回目は100%、2回目は90%、3回目以降は80%です。同じ問題で得点できるのは最初の正解時だけです。

## 過去問から類題を生成する

`example/` に `.txt`、`.md`、`.tex`、または文字情報を持つ `.pdf` を追加してください。`npm run deploy` の直前に内容を自動抽出し、Workerへ組み込みます。毎回最大3件を参考にし、元問題の丸写しを避けて数値・関数・条件を変更した類題を生成します。

画像スキャンだけのPDFは文字抽出できません。OCR済みPDFまたはテキスト形式を使用してください。

## 1. Discordアプリを準備

1. [Discord Developer Portal](https://discord.com/developers/applications) でApplicationを作成します。
2. `Bot` 画面でBotを追加し、Tokenを控えます。
3. `OAuth2 > URL Generator` で `bot` スコープを選び、権限 `View Channels` と `Send Messages` を付けてサーバーへ招待します。
4. `General Information` の Application ID と Public Key を控えます。
5. 出題先チャンネルのIDを控えます（Discordの開発者モードを有効にしてチャンネルを右クリック）。

## 2. インストールとローカル設定

```bash
npm install
cp .dev.vars.example .dev.vars
```

`.dev.vars` にDiscordとPortalAIの値を設定します。このファイルはGit管理されません。

```dotenv
DISCORD_APPLICATION_ID="..."
DISCORD_PUBLIC_KEY="..."
DISCORD_BOT_TOKEN="..."
DISCORD_CHANNEL_ID="..."
DISCORD_GUILD_ID="..."
PORTALAI_API_KEY="..."
```

## 3. Cloudflareへシークレットを登録

ログイン後、値をコマンド引数へ書かず、各コマンドの対話入力で登録します。

```bash
npx wrangler login
npx wrangler secret put DISCORD_APPLICATION_ID
npx wrangler secret put DISCORD_PUBLIC_KEY
npx wrangler secret put DISCORD_BOT_TOKEN
npx wrangler secret put DISCORD_CHANNEL_ID
npx wrangler secret put PORTALAI_API_KEY
```

接続先は `https://openrouter.ai/api/v1/chat/completions`、認証は `Authorization: Bearer <PortalAIのAPIキー>` です。リクエストはOpenAI互換のChat Completions形式です。

モデルは `wrangler.jsonc` の `PORTALAI_MODEL` で変更できます。既定値は `openai/gpt-5` です。PortalAI画面で利用可能と表示されるモデルIDを指定してください。

PortalAIのAPIキーが更新・失効した場合は、同じ `wrangler secret put PORTALAI_API_KEY` を実行して手動更新してください。現在、PortalAI画面からCloudflare Secretへの自動取得は実装していません。キーをソースコードやチャットへ貼り付けないでください。

## 4. デプロイとDiscord接続

```bash
npx wrangler d1 migrations apply integral-study-scores --remote
npm run deploy
```

デプロイ後に表示されるWorker URLへ `/interactions` を付け、Discord Developer Portalの `General Information > Interactions Endpoint URL` に設定します。

例: `https://integral-study-discord-bot.<subdomain>.workers.dev/interactions`

手動出題コマンドも登録できます。

- `/bibun`: 微分問題を1問生成
- `/sekibun`: 積分問題を1問生成
- `/problem`: 微分1問と積分1問をまとめて生成
- `/score`: 自分の合計スコア・正解数・提出回数を表示
- `/history`: 自分の最近の提出履歴を表示
- `/ranking`: サーバー内のスコアランキングを表示

`.dev.vars` の値を使用します。`DISCORD_GUILD_ID` を設定するとテストサーバーだけへ即時登録し、未設定ならグローバル登録します。

```bash
npm run register
```

## 5. 確認

```bash
npm run typecheck
npm test
npm run build
```

ローカルのCron実行は次の手順で確認できます（実際にPortalAI/OpenRouter APIとDiscord APIを呼びます）。

```bash
npm run dev
curl "http://localhost:8787/cdn-cgi/handler/scheduled"
```

## 時刻を変更する

`wrangler.jsonc` の `triggers.crons` はUTCです。たとえば日本時間07:30は前日22:30 UTCなので `30 22 * * *` にします。変更後は再デプロイしてください。Cronの反映には数分かかることがあります。

## セキュリティ

- Discordからの全InteractionでEd25519署名を検証します。
- APIキーとBot TokenはWorkers Secretsに保存し、ソースへ含めません。
- Botの投稿ではメンションを無効化しています。
- `/health` は秘密情報を含まず、稼働状態だけを返します。
# MathBot
