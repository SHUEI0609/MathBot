const { DISCORD_APPLICATION_ID, DISCORD_BOT_TOKEN, DISCORD_GUILD_ID } = process.env;

if (!DISCORD_APPLICATION_ID || !DISCORD_BOT_TOKEN) {
  console.error("DISCORD_APPLICATION_ID と DISCORD_BOT_TOKEN を環境変数に設定してください。");
  process.exit(1);
}

const commands = [
  {
    name: "bibun",
    description: "編入試験対策の微分問題を1問出題します",
    type: 1,
  },
  {
    name: "sekibun",
    description: "編入試験対策の積分問題を1問出題します",
    type: 1,
  },
  {
    name: "problem",
    description: "編入試験対策の微分1問と積分1問をまとめて出題します",
    type: 1,
  },
  {
    name: "score",
    description: "自分の合計スコアと正解数を表示します",
    type: 1,
  },
  {
    name: "history",
    description: "自分の最近の提出履歴を表示します",
    type: 1,
  },
  {
    name: "ranking",
    description: "このサーバーのスコアランキングを表示します",
    type: 1,
  },
];

const scope = DISCORD_GUILD_ID ? `guilds/${DISCORD_GUILD_ID}` : "commands";
const url = DISCORD_GUILD_ID
  ? `https://discord.com/api/v10/applications/${DISCORD_APPLICATION_ID}/${scope}/commands`
  : `https://discord.com/api/v10/applications/${DISCORD_APPLICATION_ID}/commands`;

const response = await fetch(url, {
  method: "PUT",
  headers: {
    Authorization: `Bot ${DISCORD_BOT_TOKEN}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify(commands),
});

if (!response.ok) {
  console.error(`Discord API error (${response.status}): ${await response.text()}`);
  process.exit(1);
}

console.log(
  `${commands.map(({ name }) => `/${name}`).join("、")} を${DISCORD_GUILD_ID ? "テストサーバー" : "グローバル"}に登録しました。`,
);
