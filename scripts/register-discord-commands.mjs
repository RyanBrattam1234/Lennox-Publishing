import { registerDiscordBookCommand } from "../server/discord-book-commands.mjs";

await registerDiscordBookCommand(
  process.env.DISCORD_BOT_TOKEN,
  process.env.DISCORD_CLIENT_ID,
);
console.log("Registered the /buch command for the configured Discord server.");
