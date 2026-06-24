const {
  Client,
  GatewayIntentBits,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder
} = require('discord.js')
const mongoose = require('mongoose')
const config = require('./config')
const questions = require('./questions')

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
})

mongoose.connect(config.mongoUri)
  .then(() => console.log('✅ MongoDB connecté'))
  .catch(err => console.error('❌ MongoDB erreur:', err))

const scoreSchema = new mongoose.Schema({
  userId: String,
  username: String,
  score: Number,
  week: String
})
const Score = mongoose.model('Score', scoreSchema)

function getWeek() {
  const now = new Date()
  const start = new Date(now.getFullYear(), 0, 1)
  const weekNum = Math.ceil(((now - start) / 86400000 + start.getDay() + 1) / 7)
  return `${now.getFullYear()}-W${weekNum}`
}

async function startQuiz() {
  const channel = await client.channels.fetch(config.quizChannelId)
  const week = getWeek()
  const participants = {}

  const startEmbed = new EmbedBuilder()
    .setTitle('🧠 QUIZ TRADING — ÇA COMMENCE DANS 30 SECONDES !')
    .setDescription('Préparez-vous ! Le quiz de la semaine démarre dans 30 secondes.\n\nVous aurez **10 secondes** par question. Rapidité et précision sont récompensées ! 🚀')
    .setColor('#FFD700')

  await channel.send({ embeds: [startEmbed] })
  await new Promise(r => setTimeout(r, 30000))

  for (let i = 0; i < questions.length; i++) {
    const q = questions[i]

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`quiz_A_${i}`).setLabel('A').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`quiz_B_${i}`).setLabel('B').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`quiz_C_${i}`).setLabel('C').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId(`quiz_D_${i}`).setLabel('D').setStyle(ButtonStyle.Primary),
    )

    const embed = new EmbedBuilder()
      .setTitle(`❓ Question ${i + 1} / ${questions.length}`)
      .setDescription(q.question + '\n\n' + q.choices.join('\n'))
      .setColor('#0099ff')
      .setFooter({ text: `⏱️ ${config.questionTimer / 1000} secondes pour répondre !` })

    const answered = new Set()
    const msg = await channel.send({ embeds: [embed], components: [row] })
    const startTime = Date.now()

    const collector = msg.createMessageComponentCollector({ time: config.questionTimer })

    collector.on('collect', async interaction => {
      if (answered.has(interaction.user.id)) {
        await interaction.reply({ content: '❌ Tu as déjà répondu à cette question !', ephemeral: true })
        return
      }

      answered.add(interaction.user.id)
      const choice = interaction.customId.split('_')[1]
      const responseTime = Date.now() - startTime
      const speedBonus = Math.max(0, Math.round((config.questionTimer - responseTime) / 1000))

      if (!participants[interaction.user.id]) {
        participants[interaction.user.id] = { username: interaction.user.username, score: 0 }
      }

      if (choice === q.answer) {
        const pointsGagnes = 10 + speedBonus
        participants[interaction.user.id].score += pointsGagnes
        await interaction.reply({ content: `✅ Bonne réponse ! **+${pointsGagnes} pts** (dont +${speedBonus} pts bonus rapidité)`, ephemeral: true })
      } else {
        await interaction.reply({ content: `❌ Mauvaise réponse ! La bonne réponse était **${q.answer}**`, ephemeral: true })
      }
    })

    await new Promise(r => setTimeout(r, config.questionTimer + 1000))

    await msg.edit({ components: [] })
    await channel.send(`✅ Réponse : **${q.answer}** — ${q.choices.find(c => c.startsWith(q.answer))}`)
    await new Promise(r => setTimeout(r, 3000))
  }

  // Sauvegarder les scores
  for (const [userId, data] of Object.entries(participants)) {
    const existing = await Score.findOne({ userId, week })
    if (existing) {
      existing.score = Math.max(existing.score, data.score)
      await existing.save()
    } else {
      await Score.create({ userId, username: data.username, score: data.score, week })
    }
  }

  // Afficher le classement final
  const scores = await Score.find({ week }).sort({ score: -1 }).limit(10)

  if (scores.length === 0) {
    await channel.send('😢 Personne n\'a participé cette semaine !')
    return
  }

  const medals = ['🥇', '🥈', '🥉']
  const classement = scores.map((s, i) => `${medals[i] || `${i + 1}.`} **${s.username}** — ${s.score} pts`).join('\n')

  const finalEmbed = new EmbedBuilder()
    .setTitle('🏆 CLASSEMENT DU QUIZ — CETTE SEMAINE')
    .setDescription(classement)
    .setColor('#FFD700')
    .setFooter({ text: 'Le gagnant remporte un compte de trading ! 🎁' })

  await channel.send({ embeds: [finalEmbed] })
}

client.on('ready', () => {
  console.log(`✅ Bot connecté : ${client.user.tag}`)

  // Vérifier toutes les minutes si c'est l'heure du quiz (vendredi 16h00)
  setInterval(() => {
    const now = new Date()
    if (now.getDay() === 5 && now.getHours() === 16 && now.getMinutes() === 0) {
      startQuiz()
    }
  }, 60000)
})

// Commande manuelle pour tester : tape !quiz dans Discord en tant qu'admin
client.on('messageCreate', async msg => {
  if (msg.content === '!quiz' && msg.member?.permissions.has('Administrator')) {
    startQuiz()
  }
})

client.login(config.token)
