// commands: Map name -> { description, run(userName) }
module.exports = async function startBot(commands) {
  const token = process.env.DISCORD_TOKEN;
  if (!token) throw new Error("Set the DISCORD_TOKEN variable first");
  let discord;
  try { discord = require("discord.js"); }
  catch { throw new Error("Install discord.js first: npm install discord.js"); }

  const client = new discord.Client({ intents: [discord.GatewayIntentBits.Guilds, ...(commands.welcome || commands.autorole ? [discord.GatewayIntentBits.GuildMembers] : [])] });
  const buttons = new Map(), menus = new Map();
  client.on("guildMemberAdd", async (member) => {
    if (commands.autorole) member.roles.add(commands.autorole).catch((e) => console.log("EOT bot error: " + e.message));
    const w = commands.welcome;
    const channel = w && member.guild.channels.cache.get(w.channel);
    if (channel) channel.send({ content: w.message.replaceAll("{user}", `<@${member.id}>`).slice(0, 2000), allowedMentions: { users: [member.id] } }).catch(() => {});
  });
  client.once("clientReady", async () => {
    await client.application.commands.set([...commands].map(([name, c]) => ({
      name, description: c.description,
      ...(c.admin ? { default_member_permissions: "8", dm_permission: false } : {}),
      options: [...c.options].sort((a, b) => b.required - a.required).map((o) => ({ type: 3, name: o.name, description: o.name, required: o.required })),
    })));
    console.log("Discord bot ready");
  });
  client.on("interactionCreate", async (i) => {
    if (i.isButton()) {
      const reply = buttons.get(i.customId);
      if (reply?.fields) return i.showModal({
        custom_id: i.customId, title: reply.title,
        components: reply.fields.map((label, n) => ({ type: 1, components: [{ type: 4, custom_id: "f" + n, label, style: 1, max_length: 300 }] })),
      }).catch((e) => console.log("EOT bot error: " + e.message));
      return i.reply({ content: reply ?? "This button has expired", flags: 64, allowedMentions: { parse: [] } }).catch(() => {});
    }
    if (i.isModalSubmit()) {
      const form = buttons.get(i.customId);
      let content = form?.reply ?? "This form has expired";
      form?.fields.forEach((label, n) => { content = content.replaceAll(`{${label}}`, () => i.fields.getTextInputValue("f" + n)); });
      return i.reply({ content: content.slice(0, 2000), flags: 64, allowedMentions: { parse: [] } }).catch(() => {});
    }
    if (i.isStringSelectMenu()) {
      const replies = menus.get(i.customId), choice = i.values[0];
      const reply = replies instanceof Map ? replies.get(choice) : replies;
      return i.reply({ content: String(reply ?? `You chose ${choice}`).slice(0, 2000), flags: 64, allowedMentions: { parse: [] } }).catch(() => {});
    }
    if (!i.isChatInputCommand() || !commands.has(i.commandName)) return;
    if (commands.get(i.commandName).admin && !i.memberPermissions?.has("Administrator"))
      return i.reply({ content: "Administrators only", flags: 64 }).catch(() => {});
    try {
      await i.deferReply();
      const given = {};
      for (const o of i.options.data) given[o.name] = /^-?\d+(\.\d+)?$/.test(o.value) ? Number(o.value) : o.value;
      const answer = await commands.get(i.commandName).run(i.user.username, given);
      const embed = answer instanceof Map && answer.has("title")
        ? { title: String(answer.get("title")).slice(0, 256), description: String(answer.get("description") ?? "").slice(0, 4000), color: 0x8a5ce0 }
        : null;
      const components = [];
      if (answer instanceof Map && answer.has("button")) {
        if (buttons.size >= 500) buttons.delete(buttons.keys().next().value);
        const id = "eot-" + i.id;
        const reply = String(answer.get("reply") ?? "Clicked").slice(0, 2000);
        const form = answer.get("form");
        buttons.set(id, Array.isArray(form) && form.length
          ? { title: String(answer.get("button")).slice(0, 45), fields: form.slice(0, 5).map((x) => String(x).slice(0, 45)), reply }
          : reply);
        components.push({ type: 1, components: [{ type: 2, style: 1, custom_id: id, label: String(answer.get("button")).slice(0, 80) }] });
      }
      if (answer instanceof Map && Array.isArray(answer.get("menu"))) {
        const id = "eot-menu-" + i.id;
        if (menus.size >= 500) menus.delete(menus.keys().next().value);
        menus.set(id, answer.get("reply"));
        const options = answer.get("menu").slice(0, 25).map((x) => ({ label: String(x).slice(0, 100), value: String(x).slice(0, 100) }));
        components.push({ type: 1, components: [{ type: 3, custom_id: id, options }] });
      }
      await i.editReply({ components, ...(embed ? { embeds: [embed] } : { content: String(answer ?? "Done").slice(0, 2000) || "Done" }), allowedMentions: { parse: [] } });
    } catch (err) {
      console.log("EOT bot error: " + err.message);
      await i.editReply("Command failed").catch(() => {});
    }
  });
  await client.login(token);
};
