// ========================================
// BOT TELEGRAM NODE.JS PANEL CREATOR
// ========================================

const TelegramBot = require('node-telegram-bot-api');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const config = require('./config');

// ========================================
// ANTI ERROR & EXCEPTION HANDLING SYSTEM
// ========================================

// Global error handler untuk uncaught exceptions
process.on('uncaughtException', (error) => {
  console.error('❌ UNCAUGHT EXCEPTION:', error.message);
  console.error('Stack:', error.stack);
  // Bot tetap jalan meskipun ada error
});

// Global error handler untuk unhandled promise rejections
process.on('unhandledRejection', (reason, promise) => {
  console.error('❌ UNHANDLED REJECTION:', reason);
  // Bot tetap jalan meskipun ada unhandled rejection
});

// Inisialisasi Bot dengan robust polling options
const bot = new TelegramBot(config.botToken, { 
  polling: {
    interval: 300,
    autoStart: true,
    params: {
      timeout: 10,
      allowed_updates: ['message', 'callback_query', 'my_chat_member']
    }
  }
});

// Bot polling error handler
bot.on('polling_error', (error) => {
  console.error('⚠️ POLLING ERROR:', error.code || error.message);
  if (error.message && error.message.includes('409')) {
    console.log('⚠️ Bot instance conflict - restart diperlukan');
  }
});

// Bot error handler umum
bot.on('error', (error) => {
  console.error('⚠️ BOT ERROR:', error.message);
});

// ========================================
// SAFE MESSAGE WRAPPER FUNCTIONS
// ========================================

// Safe send message wrapper
async function safeSendMessage(chatId, text, options = {}) {
  try {
    if (!chatId || !text) {
      console.warn('⚠️ Missing chatId or text for sendMessage');
      return null;
    }
    
    // Validate text length (max 4096 chars)
    const safeText = String(text).substring(0, 4096);
    
    return await bot.sendMessage(chatId, safeText, {
      parse_mode: 'Markdown',
      disable_web_page_preview: true,
      ...options
    }).catch(err => {
      console.error('Error sending message:', err.message);
      return null;
    });
  } catch (error) {
    console.error('SafeSendMessage Error:', error.message);
    return null;
  }
}

// Safe edit message wrapper
async function safeEditMessageText(text, options = {}) {
  try {
    if (!text || !options.chat_id || !options.message_id) {
      console.warn('⚠️ Missing required fields for editMessageText');
      return null;
    }
    
    // Validate text length (max 4096 chars)
    const safeText = String(text).substring(0, 4096);
    
    return await bot.editMessageText(safeText, {
      parse_mode: 'Markdown',
      disable_web_page_preview: true,
      ...options
    }).catch(err => {
      console.error('Error editing message:', err.message);
      return null;
    });
  } catch (error) {
    console.error('SafeEditMessageText Error:', error.message);
    return null;
  }
}

// Safe answer callback query wrapper
async function safeAnswerCallbackQuery(queryId, text = '', showAlert = false) {
  try {
    if (!queryId) {
      console.warn('⚠️ Missing queryId for answerCallbackQuery');
      return null;
    }
    
    return await bot.answerCallbackQuery(queryId, text, showAlert).catch(err => {
      console.error('Error answering callback query:', err.message);
      return null;
    });
  } catch (error) {
    console.error('SafeAnswerCallbackQuery Error:', error.message);
    return null;
  }
}

// ========================================
// AXIOS CONFIGURATION & RETRY LOGIC
// ========================================

// Setup axios dengan timeout dan error handling
axios.defaults.timeout = 15000; // 15 detik timeout
axios.defaults.validateStatus = () => true; // Jangan throw error untuk status apapun

// Retry function untuk axios requests yang gagal
async function axiosRetry(fn, retries = 3, delay = 1000) {
  try {
    return await fn();
  } catch (error) {
    if (retries > 0) {
      console.log(`⚠️ Request retry ${4 - retries}/3, tunggu ${delay}ms...`);
      await new Promise(resolve => setTimeout(resolve, delay));
      return axiosRetry(fn, retries - 1, delay * 1.5);
    }
    console.error('❌ Request failed after 3 retries:', error.message);
    throw error;
  }
}

// ========================================
// DATABASE MANAGEMENT
// ========================================

class DatabaseManager {
  constructor(filePath) {
    this.filePath = filePath;
    this.data = this.load();
  }

  load() {
    try {
      if (fs.existsSync(this.filePath)) {
        return JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      }
    } catch (error) {
      console.error('Error loading database:', error);
    }
    return this.getDefaultData();
  }

  save() {
    try {
      fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2));
      return true;
    } catch (error) {
      console.error('Error saving database:', error);
      return false;
    }
  }

  getDefaultData() {
    return {
      users: [],
      servers: [],
      admins: [],
      dealers: [],
      maintenance: false,
      lastBackup: null
    };
  }

  addUser(userId, username, email, ramSelected) {
    const userExists = this.data.users.find(u => u.id === userId);
    if (userExists) return false;

    this.data.users.push({
      id: userId,
      username: username,
      email: email,
      ramSelected: ramSelected,
      createdAt: new Date().toISOString(),
      status: 'active',
      servers: []
    });
    return this.save();
  }

  addServer(userId, serverId, serverName, ram) {
    const userIndex = this.data.users.findIndex(u => u.id === userId);
    if (userIndex === -1) return false;

    const server = {
      serverId: serverId,
      serverName: serverName,
      ram: ram,
      createdAt: new Date().toISOString(),
      status: 'active'
    };

    this.data.users[userIndex].servers.push(server);
    this.data.servers.push({
      ...server,
      userId: userId
    });
    return this.save();
  }

  getUser(userId) {
    return this.data.users.find(u => u.id === userId);
  }

  getUserServers(userId) {
    return this.data.servers.filter(s => s.userId === userId);
  }

  getAllUsers() {
    return this.data.users;
  }

  getAllServers() {
    return this.data.servers;
  }

  setMaintenance(status) {
    this.data.maintenance = status;
    return this.save();
  }

  getMaintenance() {
    return this.data.maintenance || false;
  }

  setLastBackup() {
    this.data.lastBackup = new Date().toISOString();
    return this.save();
  }
}

const db = new DatabaseManager(config.databaseFile);

// ========================================
// HELPER FUNCTIONS
// ========================================

// Cek apakah user sudah join channel
async function isUserJoinedChannel(userId) {
  try {
    const member = await bot.getChatMember(`@${config.channelUsername}`, userId);
    return member.status === 'member' || member.status === 'administrator' || member.status === 'creator';
  } catch (error) {
    console.error('Error checking channel membership:', error);
    return false;
  }
}

// Validasi username
function isValidUsername(username) {
  return /^[a-zA-Z0-9_]{3,20}$/.test(username);
}

// Cek username di panel
async function checkUsernameExists(username) {
  try {
    const response = await axios.get(
      `${config.panelDomain}/api/application/users?filter[username]=${username}`,
      {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${config.adminToken}`
        }
      }
    );
    return response.data.data.length > 0;
  } catch (error) {
    console.error('Error checking username:', error);
    return false;
  }
}

// Buat user di panel Pterodactyl
async function createPanelUser(username, email, password) {
  try {
    const response = await axios.post(
      `${config.panelDomain}/api/application/users`,
      {
        email: email,
        username: username,
        first_name: username,
        last_name: 'User',
        language: 'en',
        root_admin: false,
        password: password
      },
      {
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.adminToken}`
        }
      }
    );

    if (response.data.object === 'user') {
      return {
        success: true,
        data: response.data.attributes
      };
    }
    return { success: false, error: 'Failed to create user' };
  } catch (error) {
    console.error('Error creating panel user:', error.response?.data || error);
    return { success: false, error: error.response?.data?.errors?.[0]?.detail || 'Error creating user' };
  }
}

// Buat server Node.js di panel Pterodactyl (V1 API)
async function createPanelServer(userId, serverName, ram) {
  try {
    // Generate nama server unik
    const uniqueServerName = `${serverName}-${Date.now()}`;
    
    // Generate password
    const password = Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);

    const response = await axios.post(
      `${config.panelDomain}/api/application/servers`,
      {
        name: uniqueServerName,
        user_id: userId,
        egg_id: config.eggId,
        docker_image: 'ghcr.io/pterodactyl/yolks:nodejs_18', // Node.js 18 image
        startup: 'node index.js', // Node.js startup command
        limits: {
          memory: ram,
          swap: 0,
          disk: config.diskSpace,
          io: 500,
          cpu: config.cpuLimit,
          threads: null
        },
        feature_limits: {
          databases: config.databases,
          backups: config.backups,
          allocations: config.allocations
        },
        deploy: {
          locations: [config.locationId],
          dedicated_ip: false,
          port_range: []
        },
        start_on_completion: true,
        skip_scripts: false
      },
      {
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.adminToken}`
        }
      }
    );

    if (response.data.object === 'server') {
      return {
        success: true,
        data: {
          serverId: response.data.attributes.id,
          serverName: response.data.attributes.name,
          uuid: response.data.attributes.uuid,
          password: password
        }
      };
    }
    return { success: false, error: 'Failed to create server' };
  } catch (error) {
    console.error('Error creating panel server:', error.response?.data || error);
    return { success: false, error: error.response?.data?.errors?.[0]?.detail || 'Error creating server' };
  }
}

// Generate password
function generatePassword() {
  return Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
}

// ========================================
// COMMAND HANDLERS
// ========================================

// /start command
bot.onText(/\/start/, async (msg) => {
  try {
    const chatId = msg.chat?.id;
    const userId = msg.from?.id;

    if (!chatId || !userId) {
      console.warn('⚠️ Invalid message data for /start');
      return;
    }

    // Cek apakah owner
    if (userId === config.ownerUserId) {
      await safeSendMessage(chatId, config.ownerWelcomeMessage, {
        reply_markup: {
          inline_keyboard: [
            [{ text: '👨‍💼 Owner Menu', callback_data: 'owner_menu' }],
            [{ text: '📘 Bantuan', callback_data: 'help' }]
          ]
        }
      });
      return;
    }

    // Cek apakah user sudah join channel
    const isJoined = await isUserJoinedChannel(userId);
    
    if (!isJoined) {
    bot.sendMessage(chatId, `❌ *Anda harus join channel terlebih dahulu!*\n\n📢 Channel: @${config.channelUsername}\n\nSilakan join channel dan ketik /menu untuk memulai.`, {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '📢 Join Channel', url: `https://t.me/${config.channelUsername}` }]
        ]
      }
    });
    return;
    }

    // User sudah join
    await safeSendMessage(chatId, config.welcomeMessage, {
      reply_markup: {
        inline_keyboard: [
          [{ text: '🚀 Buat Panel Node.js Baru', callback_data: 'create_panel' }],
          [{ text: '📊 Status Panel Saya', callback_data: 'my_status' }],
          [{ text: '📘 Bantuan', callback_data: 'help' }]
        ]
      }
    });
  } catch (error) {
    console.error('❌ /start Command Error:', error.message);
    await safeSendMessage(msg.chat?.id, '❌ Terjadi error. Silakan coba lagi.').catch(() => {});
  }
});

// /update command - Auto update bot dari GitHub (OWNER ONLY)
bot.onText(/\/update/, async (msg) => {
  try {
    const chatId = msg.chat?.id;
    const userId = msg.from?.id;

    if (!chatId || !userId) {
      console.warn('⚠️ Invalid message data for /update');
      return;
    }

    // Hanya owner yang bisa menggunakan
    if (userId !== config.ownerUserId) {
      await safeSendMessage(chatId, `🔐 *Command Terbatas*\n\nHanya owner yang dapat menggunakan perintah ini.`);
      return;
    }

    // Jalankan update
    await updateBotCode(chatId);
  } catch (error) {
    console.error('❌ /update Command Error:', error.message);
    await safeSendMessage(msg.chat?.id, '❌ Terjadi error: ' + error.message).catch(() => {});
  }
});

// /menu command
bot.onText(/\/menu/, async (msg) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id;

  // Cek apakah owner
  if (userId === config.ownerUserId) {
    bot.sendMessage(chatId, config.ownerWelcomeMessage, {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '👨‍💼 Owner Menu', callback_data: 'owner_menu' }],
          [{ text: '📘 Bantuan', callback_data: 'help' }]
        ]
      }
    });
    return;
  }

  // Cek apakah user sudah join channel
  const isJoined = await isUserJoinedChannel(userId);
  
  if (!isJoined) {
    bot.sendMessage(chatId, config.messages.channelNotJoined, {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '📢 Join Channel', url: `https://t.me/${config.channelUsername}` }]
        ]
      }
    });
    return;
  }

  bot.sendMessage(chatId, `📋 *Menu Utama - Node.js Panel*\n\nPilih aksi yang ingin Anda lakukan:`, {
    parse_mode: 'Markdown',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🚀 Buat Panel Node.js Baru', callback_data: 'create_panel' }],
        [{ text: '📊 Status Panel Saya', callback_data: 'my_status' }],
        [{ text: '📘 Bantuan', callback_data: 'help' }]
      ]
    }
  });
});

// /ownermenu command
bot.onText(/\/ownermenu/, (msg) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id;

  if (userId !== config.ownerUserId) {
    bot.sendMessage(chatId, '❌ *Hanya Owner yang bisa menggunakan command ini!*', {
      parse_mode: 'Markdown'
    });
    return;
  }

  bot.sendMessage(chatId, `👨‍💼 *Menu Owner*\n\nPilih fitur yang ingin digunakan:`, {
    parse_mode: 'Markdown',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🔧 Maintenance', callback_data: 'owner_maintenance' }],
        [{ text: '📢 Broadcast', callback_data: 'owner_broadcast' }],
        [{ text: '👥 Kelola User', callback_data: 'owner_users' }],
        [{ text: '🖥️ Lihat Server', callback_data: 'owner_servers' }],
        [{ text: '💾 Backup Database', callback_data: 'owner_backup' }],
        [{ text: '⬅️ Kembali', callback_data: 'back_main' }]
      ]
    }
  });
});

// ========================================
// CALLBACK QUERY HANDLERS
// ========================================

// Create Panel Flow
bot.on('callback_query', async (query) => {
  try {
    const chatId = query.message?.chat?.id;
    const userId = query.from?.id;
    const data = query.data;

    // Validasi data callback
    if (!chatId || !userId || !data) {
      console.warn('⚠️ Invalid callback_query data:', { chatId, userId, data });
      await safeAnswerCallbackQuery(query.id, '❌ Error: Data tidak valid', true);
      return;
    }

    // Edit message untuk menghilangkan loading animation
    await safeAnswerCallbackQuery(query.id, '');

    // Owner Menu
    if (data === 'owner_menu') {
      await safeEditMessageText(`👨‍💼 *Menu Owner*\n\nPilih fitur yang ingin digunakan:`, {
        chat_id: chatId,
        message_id: query.message.message_id,
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🔧 Maintenance', callback_data: 'owner_maintenance' }],
            [{ text: '📢 Broadcast', callback_data: 'owner_broadcast' }],
            [{ text: '👥 Kelola User', callback_data: 'owner_users' }],
            [{ text: '🖥️ Lihat Server', callback_data: 'owner_servers' }],
            [{ text: '💾 Backup Database', callback_data: 'owner_backup' }],
          [{ text: '📤 Auto Update Bot', callback_data: 'owner_update' }],
          [{ text: '⬅️ Kembali', callback_data: 'back_main' }]
        ]
      }
    });
    return;
  }

  // Create Panel
  if (data === 'create_panel') {
    if (userId !== config.ownerUserId) {
      const isJoined = await isUserJoinedChannel(userId);
      if (!isJoined) {
        bot.answerCallbackQuery(query.id, '❌ Anda harus join channel terlebih dahulu!', true);
        return;
      }
    }

    bot.editMessageText(`🚀 *Pilih Spesifikasi RAM*\n\nPilih jumlah RAM yang Anda inginkan untuk panel Node.js:`, {
      chat_id: chatId,
      message_id: query.message.message_id,
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          ...config.ramOptions.map(ram => [{ text: ram.label, callback_data: `ram_${ram.value}` }]),
          [{ text: '⬅️ Kembali', callback_data: 'back_main' }]
        ]
      }
    });
    return;
  }

  // RAM Selection
  if (data.startsWith('ram_')) {
    const ramValue = parseInt(data.split('_')[1]);
    const ramLabel = config.ramOptions.find(r => r.value === ramValue)?.label;

    bot.editMessageText(`📝 *Silakan masukkan username panel Anda*\n\n💡 Requirements:\n• Minimal 3 karakter\n• Maksimal 20 karakter\n• Hanya huruf, angka, dan underscore\n\nSpesifikasi RAM yang dipilih: *${ramLabel}*\n\nTipe Panel: *Node.js*`, {
      chat_id: chatId,
      message_id: query.message.message_id,
      parse_mode: 'Markdown'
    });

    // Store RAM selection sementara
    bot.once('message', async (msg) => {
      await handleUsernameInput(msg, ramValue, ramLabel);
    });
    return;
  }

  // My Status
  if (data === 'my_status') {
    const user = db.getUser(userId);
    if (!user) {
      bot.editMessageText('❌ *Anda belum membuat panel apapun!*\n\nGunakan tombol "Buat Panel Node.js Baru" untuk membuat panel pertama Anda.', {
        chat_id: chatId,
        message_id: query.message.message_id,
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🚀 Buat Panel Node.js Baru', callback_data: 'create_panel' }],
            [{ text: '⬅️ Kembali', callback_data: 'back_main' }]
          ]
        }
      });
    } else {
      let statusText = `👤 *Status Panel Node.js Anda*\n\n`;
      statusText += `Username: \`${user.username}\`\n`;
      statusText += `Email: ${user.email}\n`;
      statusText += `RAM: ${user.ramSelected} MB\n`;
      statusText += `Status: ${user.status}\n`;
      statusText += `Dibuat: ${new Date(user.createdAt).toLocaleDateString('id-ID')}\n`;
      statusText += `Total Server: ${user.servers.length}\n\n`;

      if (user.servers.length > 0) {
        statusText += `📊 *Server Node.js Anda:*\n`;
        user.servers.forEach((server, index) => {
          statusText += `\n${index + 1}. ${server.serverName}\n`;
          statusText += `   ID: ${server.serverId}\n`;
          statusText += `   RAM: ${server.ram} MB\n`;
        });
      }

      bot.editMessageText(statusText, {
        chat_id: chatId,
        message_id: query.message.message_id,
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [{ text: '⬅️ Kembali', callback_data: 'back_main' }]
          ]
        }
      });
    }
    return;
  }

  // Owner Maintenance
  if (data === 'owner_maintenance') {
    if (userId !== config.ownerUserId) {
      bot.answerCallbackQuery(query.id, '❌ Hanya Owner!', true);
      return;
    }

    const currentStatus = db.getMaintenance();
    const newStatus = !currentStatus;

    bot.editMessageText(`🔧 *Maintenance*\n\nStatus saat ini: ${currentStatus ? '🟢 ON' : '🔴 OFF'}\n\nPilih aksi:`, {
      chat_id: chatId,
      message_id: query.message.message_id,
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: currentStatus ? '✅ Matikan' : '🚨 Aktifkan', callback_data: 'toggle_maintenance' }],
          [{ text: '⬅️ Kembali', callback_data: 'owner_menu' }]
        ]
      }
    });
    return;
  }

  // Toggle Maintenance
  if (data === 'toggle_maintenance') {
    if (userId !== config.ownerUserId) {
      bot.answerCallbackQuery(query.id, '❌ Hanya Owner!', true);
      return;
    }

    const currentStatus = db.getMaintenance();
    const newStatus = !currentStatus;
    db.setMaintenance(newStatus);

    bot.editMessageText(`🔧 *Maintenance Diubah*\n\nStatus: ${newStatus ? '🟢 ON (Maintenance aktif, user tidak bisa membuat panel Node.js)' : '🔴 OFF (Maintenance nonaktif)'}`, {
      chat_id: chatId,
      message_id: query.message.message_id,
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '⬅️ Kembali', callback_data: 'owner_maintenance' }],
          [{ text: '👨‍💼 Owner Menu', callback_data: 'owner_menu' }]
        ]
      }
    });
    return;
  }

  // Owner Broadcast
  if (data === 'owner_broadcast') {
    if (userId !== config.ownerUserId) {
      bot.answerCallbackQuery(query.id, '❌ Hanya Owner!', true);
      return;
    }

    bot.editMessageText(`📢 *Broadcast Message*\n\nSilakan ketik pesan yang ingin di-broadcast ke semua user:`, {
      chat_id: chatId,
      message_id: query.message.message_id,
      parse_mode: 'Markdown'
    });

    bot.once('message', async (msg) => {
      if (msg.from.id !== userId) return;

      const broadcastText = msg.text;
      const allUsers = db.getAllUsers();

      bot.sendMessage(chatId, `📤 *Mengirim broadcast ke ${allUsers.length} user...*`, {
        parse_mode: 'Markdown'
      });

      let successCount = 0;
      let failedCount = 0;

      for (const user of allUsers) {
        try {
          await bot.sendMessage(user.id, `📢 *Broadcast dari Owner*\n\n${broadcastText}`, {
            parse_mode: 'Markdown'
          });
          successCount++;
        } catch (error) {
          failedCount++;
          console.error(`Failed to broadcast to user ${user.id}:`, error);
        }
      }

      bot.sendMessage(chatId, `✅ *Broadcast Selesai*\n\n📤 Terkirim: ${successCount}\n❌ Gagal: ${failedCount}`, {
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [{ text: '👨‍💼 Owner Menu', callback_data: 'owner_menu' }]
          ]
        }
      });
    });
    return;
  }

  // Owner Users
  if (data === 'owner_users') {
    if (userId !== config.ownerUserId) {
      bot.answerCallbackQuery(query.id, '❌ Hanya Owner!', true);
      return;
    }

    const allUsers = db.getAllUsers();
    let usersText = `👥 *Daftar User Node.js Panel*\n\nTotal: ${allUsers.length} user\n\n`;

    if (allUsers.length === 0) {
      usersText += '📭 Belum ada user terdaftar.';
    } else {
      allUsers.forEach((user, index) => {
        usersText += `${index + 1}. ${user.username}\n`;
        usersText += `   ID: ${user.id}\n`;
        usersText += `   Email: ${user.email}\n`;
        usersText += `   Servers: ${user.servers.length}\n\n`;
      });
    }

    bot.editMessageText(usersText, {
      chat_id: chatId,
      message_id: query.message.message_id,
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '⬅️ Kembali', callback_data: 'owner_menu' }]
        ]
      }
    });
    return;
  }

  // Owner Servers
  if (data === 'owner_servers') {
    if (userId !== config.ownerUserId) {
      bot.answerCallbackQuery(query.id, '❌ Hanya Owner!', true);
      return;
    }

    const allServers = db.getAllServers();
    let serversText = `🖥️ *Daftar Server Node.js*\n\nTotal: ${allServers.length} server\n\n`;

    if (allServers.length === 0) {
      serversText += '📭 Belum ada server terdaftar.';
    } else {
      allServers.forEach((server, index) => {
        serversText += `${index + 1}. ${server.serverName}\n`;
        serversText += `   ID Server: ${server.serverId}\n`;
        serversText += `   RAM: ${server.ram} MB\n`;
        serversText += `   User ID: ${server.userId}\n\n`;
      });
    }

    bot.editMessageText(serversText, {
      chat_id: chatId,
      message_id: query.message.message_id,
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '⬅️ Kembali', callback_data: 'owner_menu' }]
        ]
      }
    });
    return;
  }

  // Owner Update
  if (data === 'owner_update') {
    if (userId !== config.ownerUserId) {
      bot.answerCallbackQuery(query.id, '❌ Hanya Owner!', true);
      return;
    }

    bot.editMessageText(`📤 *Auto Update Bot Dari GitHub*\n\nOpsi update:`, {
      chat_id: chatId,
      message_id: query.message.message_id,
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🔄 Cek & Update Bot', callback_data: 'check_update' }],
          [{ text: '⚙️ Konfigurasi Repository', callback_data: 'config_update' }],
          [{ text: '📖 Cara Menggunakan', callback_data: 'help_update' }],
          [{ text: '⬅️ Kembali', callback_data: 'owner_menu' }]
        ]
      }
    });
    return;
  }

  // Owner Backup
  if (data === 'owner_backup') {
    if (userId !== config.ownerUserId) {
      bot.answerCallbackQuery(query.id, '❌ Hanya Owner!', true);
      return;
    }

    bot.editMessageText(`💾 *Backup Database*\n\nPilih aksi:`, {
      chat_id: chatId,
      message_id: query.message.message_id,
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '📥 Download Database', callback_data: 'backup_download' }],
          [{ text: '⬅️ Kembali', callback_data: 'owner_menu' }]
        ]
      }
    });
    return;
  }

  // Backup Download
  if (data === 'backup_download') {
    if (userId !== config.ownerUserId) {
      bot.answerCallbackQuery(query.id, '❌ Hanya Owner!', true);
      return;
    }

    try {
      db.setLastBackup();
      const databasePath = config.databaseFile;

      if (fs.existsSync(databasePath)) {
        bot.sendDocument(chatId, databasePath, {
          caption: `💾 *Backup Database Node.js Panel*\n\nWaktu: ${new Date().toLocaleString('id-ID')}\n\nTotal User: ${db.data.users.length}\nTotal Server: ${db.data.servers.length}`,
          parse_mode: 'Markdown'
        });

        bot.sendMessage(chatId, `✅ *Backup Selesai*\n\nDatabase berhasil diunduh.`, {
          parse_mode: 'Markdown',
          reply_markup: {
            inline_keyboard: [
              [{ text: '⬅️ Kembali', callback_data: 'owner_backup' }]
            ]
          }
        });
      } else {
        bot.answerCallbackQuery(query.id, '❌ File database tidak ditemukan!', true);
      }
    } catch (error) {
      console.error('Backup error:', error);
      bot.answerCallbackQuery(query.id, '❌ Terjadi kesalahan saat backup!', true);
    }
    return;
  }

  // Update - Konfigurasi
  if (data === 'config_update') {
    if (userId !== config.ownerUserId) {
      bot.answerCallbackQuery(query.id, '❌ Hanya Owner!', true);
      return;
    }

    const configText = `⚙️ *Konfigurasi Auto Update*\n\n*Status Fitur:*\n• Aktif: ${config.enableAutoUpdate ? '✅ Ya' : '❌ Tidak'}\n• Repository: ${config.githubRepo.includes('NAMA-AKUN') ? '⚠️ Belum dikonfigurasi' : '✅ Sudah dikonfigurasi'}\n• Backup Otomatis: ${config.backupIndexBefore ? '✅ Ya' : '❌ Tidak'}\n\n*Untuk Mengaktifkan:*\n\n1. Edit file \`config.js\`\n2. Cari bagian \`enableAutoUpdate\`\n3. Ubah URL repository:\n\`https://raw.githubusercontent.com/USERNAME/REPO/branch/index.js\`\n\n*Contoh:*\n\`https://raw.githubusercontent.com/john/mybot/main/index.js\`\n\n*Langkah:*\n1. Push index.js ke GitHub\n2. Ambil raw file URL\n3. Update di config.js\n4. Simpan dan restart bot\n5. Gunakan /update untuk update otomatis`;

    bot.editMessageText(configText, {
      chat_id: chatId,
      message_id: query.message.message_id,
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '⬅️ Kembali', callback_data: 'owner_update' }]
        ]
      }
    });
    return;
  }

  // Update - Bantuan
  if (data === 'help_update') {
    if (userId !== config.ownerUserId) {
      bot.answerCallbackQuery(query.id, '❌ Hanya Owner!', true);
      return;
    }

    const helpUpdateText = `📖 *Cara Menggunakan Auto Update*\n\n*Konsep:*\nBot dapat mengupdate dirinya sendiri dari GitHub repository. Fitur ini memungkinkan Anda untuk:\n• Deploy kode baru tanpa restart manual\n• Menjaga bot tetap update\n• Membuat perubahan langsung dari GitHub\n\n*Langkah Persiapan:*\n\n1️⃣ *Buat GitHub Repository*\n   • Buat repo baru di GitHub\n   • Upload file index.js\n   • Pastikan repo bersifat public\n\n2️⃣ *Ambil Raw File URL*\n   • Buka file index.js di GitHub\n   • Klik tombol "Raw"\n   • Copy URL lengkapnya\n\n3️⃣ *Update config.js*\n   • Edit githubRepo di config.js\n   • Paste URL raw file\n   • Pastikan enableAutoUpdate: true\n\n4️⃣ *Restart Bot*\n   • Simpan config.js\n   • Restart bot\n   • Bot siap update\n\n*Menggunakan Update:*\n\n• Di Telegram: ketik \`/update\`\n• Atau gunakan menu: Owner Menu → Auto Update → Cek & Update\n• Bot akan download versi terbaru\n• File lama di-backup otomatis\n• Bot restart otomatis\n\n*Catatan:*\n• Hanya owner yang bisa update\n• Backup dibuat sebelum update\n• Bot auto-restart setelah update`;

    bot.editMessageText(helpUpdateText, {
      chat_id: chatId,
      message_id: query.message.message_id,
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '⬅️ Kembali', callback_data: 'owner_update' }]
        ]
      }
    });
    return;
  }

  // Update - Cek Update
  if (data === 'check_update') {
    if (userId !== config.ownerUserId) {
      bot.answerCallbackQuery(query.id, '❌ Hanya Owner!', true);
      return;
    }

    // Jalankan update
    await updateBotCode(chatId);
    return;
  }

  // Update - Force Restart
  if (data === 'force_restart') {
    if (userId !== config.ownerUserId) {
      bot.answerCallbackQuery(query.id, '❌ Hanya Owner!', true);
      return;
    }

    bot.answerCallbackQuery(query.id, '🔄 Bot akan restart sekarang...', false);
    bot.sendMessage(chatId, `🔄 *Bot Restart*\n\nBot sedang restart untuk menerapkan perubahan...\n\n⏳ Tunggu beberapa saat...`, {
      parse_mode: 'Markdown'
    });

    setTimeout(() => {
      console.log('⏳ Bot restart dipicu oleh user...');
      process.exit(0);
    }, 2000);
    return;
  }

  // Help
  if (data === 'help') {
    const helpText = `📘 *Bantuan - Node.js Panel*\n\n*Fitur Utama:*\n✅ Buat Panel Node.js - Membuat panel Node.js Pterodactyl baru\n✅ Pilih RAM - Pilih spesifikasi RAM (1GB-6GB)\n✅ Otomatis User - User dibuat otomatis di panel\n✅ Status Panel - Lihat informasi panel Anda\n\n*Owner Fitur:*\n🔧 Maintenance - Aktifkan/matikan mode maintenance\n📢 Broadcast - Kirim pesan ke semua user\n👥 Kelola User - Lihat daftar semua user\n🖥️ Lihat Server - Lihat daftar semua server Node.js\n💾 Backup Database - Download backup database\n📤 Auto Update - Update bot dari GitHub repository\n\n*Perintah:*\n/start - Mulai bot\n/menu - Buka menu utama\n/ownermenu - Menu owner\n/update - Update bot dari GitHub (owner only)`;

    bot.editMessageText(helpText, {
      chat_id: chatId,
      message_id: query.message.message_id,
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '⬅️ Kembali', callback_data: 'back_main' }]
        ]
      }
    });
    return;
  }

  // Back to Main Menu
  if (data === 'back_main') {
    if (userId === config.ownerUserId) {
      bot.editMessageText(config.ownerWelcomeMessage, {
        chat_id: chatId,
        message_id: query.message.message_id,
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [{ text: '👨‍💼 Owner Menu', callback_data: 'owner_menu' }],
            [{ text: '📘 Bantuan', callback_data: 'help' }]
          ]
        }
      });
    } else {
      bot.editMessageText(config.welcomeMessage, {
        chat_id: chatId,
        message_id: query.message.message_id,
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🚀 Buat Panel Node.js Baru', callback_data: 'create_panel' }],
            [{ text: '📊 Status Panel Saya', callback_data: 'my_status' }],
            [{ text: '📘 Bantuan', callback_data: 'help' }]
          ]
        }
      });
    }
    return;
  }
  
} catch (error) {
    console.error('❌ Callback Query Error:', error.message);
    await safeAnswerCallbackQuery(query.id, '❌ Error: ' + error.message, true).catch(() => {});
  }
});

// ========================================
// MESSAGE HANDLERS
// ========================================

async function handleUsernameInput(msg, ramValue, ramLabel) {
  const chatId = msg.chat.id;
  const userId = msg.from.id;
  const username = msg.text.trim();

  // Cek maintenance mode
  if (db.getMaintenance() && userId !== config.ownerUserId) {
    bot.sendMessage(chatId, `🔧 *Bot sedang maintenance!*\n\nMohon tunggu beberapa saat sampai maintenance selesai.`, {
      parse_mode: 'Markdown'
    });
    return;
  }

  // Validasi username
  if (!isValidUsername(username)) {
    bot.sendMessage(chatId, `❌ *Username tidak valid!*\n\n📋 Requirements:\n• Minimal 3 karakter\n• Maksimal 20 karakter\n• Hanya huruf, angka, dan underscore\n\nSilakan gunakan username lain:`, {
      parse_mode: 'Markdown'
    });
    bot.once('message', (msg) => handleUsernameInput(msg, ramValue, ramLabel));
    return;
  }

  // Cek username sudah ada di database lokal
  const userExists = db.getUser(userId);
  if (userExists) {
    bot.sendMessage(chatId, `❌ *Anda sudah membuat panel!*\n\nUsername Anda: ${userExists.username}\n\nGunakan /menu untuk melihat status panel Anda.`, {
      parse_mode: 'Markdown'
    });
    return;
  }

  // Cek username di panel
  const usernameExistsInPanel = await checkUsernameExists(username);
  if (usernameExistsInPanel) {
    bot.sendMessage(chatId, `❌ *Username sudah digunakan di panel!*\n\nSilakan gunakan username lain:`, {
      parse_mode: 'Markdown'
    });
    bot.once('message', (msg) => handleUsernameInput(msg, ramValue, ramLabel));
    return;
  }

  // Mulai proses pembuatan
  bot.sendMessage(chatId, `⏳ *Sedang membuat panel Node.js Anda...*\n\nIni mungkin membutuhkan waktu beberapa detik.`, {
    parse_mode: 'Markdown'
  });

  try {
    // Generate email dan password
    const email = `${username}@panel.local`;
    const password = generatePassword();

    // Buat user di panel
    const userResult = await createPanelUser(username, email, password);
    if (!userResult.success) {
      bot.sendMessage(chatId, `❌ *Gagal membuat panel Node.js!*\n\n${userResult.error}`, {
        parse_mode: 'Markdown'
      });
      return;
    }

    const userData = userResult.data;

    // Buat server Node.js di panel
    const serverResult = await createPanelServer(userData.id, username, ramValue);
    if (!serverResult.success) {
      bot.sendMessage(chatId, `⚠️ *User dibuat tapi server Node.js gagal dibuat!*\n\n${serverResult.error}`, {
        parse_mode: 'Markdown'
      });
      // Tambah user ke database meski server gagal
      db.addUser(userId, username, email, ramValue);
      return;
    }

    const serverData = serverResult.data;

    // Simpan ke database
    db.addUser(userId, username, email, ramValue);
    db.addServer(userId, serverData.serverId, serverData.serverName, ramValue);

    // Kirim informasi ke user
    let successMessage = `✅ *Panel Node.js Berhasil Dibuat!*\n\n`;
    successMessage += `━━━━━━━━━━━━━━━━━━\n`;
    successMessage += `👤 *Informasi User*\n`;
    successMessage += `Username: \`${username}\`\n`;
    successMessage += `Email: \`${email}\`\n`;
    successMessage += `Password: \`${password}\`\n`;
    successMessage += `━━━━━━━━━━━━━━━━━━\n`;
    successMessage += `🖥️ *Informasi Server Node.js*\n`;
    successMessage += `Server Name: \`${serverData.serverName}\`\n`;
    successMessage += `Server ID: \`${serverData.serverId}\`\n`;
    successMessage += `UUID: \`${serverData.uuid}\`\n`;
    successMessage += `RAM: ${ramLabel}\n`;
    successMessage += `Docker Image: \`nodejs_18\`\n`;
    successMessage += `Startup: \`node index.js\`\n`;
    successMessage += `━━━━━━━━━━━━━━━━━━\n`;
    successMessage += `🔗 *Link Panel:*\n`;
    successMessage += `${config.panelDomain}`;

    bot.sendMessage(chatId, successMessage, {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🌐 Buka Panel', url: config.panelDomain }],
          [{ text: '📊 Status Saya', callback_data: 'my_status' }],
          [{ text: '📋 Menu Utama', callback_data: 'back_main' }]
        ]
      }
    });

    // Notifikasi ke owner
    if (config.ownerUserId) {
      bot.sendMessage(config.ownerUserId, `📊 *User Baru Membuat Panel Node.js*\n\nUsername: ${username}\nUser ID: ${userId}\nRAM: ${ramLabel}\nWaktu: ${new Date().toLocaleString('id-ID')}`, {
        parse_mode: 'Markdown'
      });
    }

  } catch (error) {
    console.error('Error in handleUsernameInput:', error);
    bot.sendMessage(chatId, `❌ *Terjadi kesalahan!*\n\nSilakan coba lagi atau hubungi owner.`, {
      parse_mode: 'Markdown'
    });
  }
}

// ========================================
// AUTO UPDATE COMMAND
// ========================================

// Fungsi untuk download dan update bot
async function updateBotCode(chatId) {
  try {
    if (!config.enableAutoUpdate) {
      bot.sendMessage(chatId, `⚠️ *Fitur Auto-Update Dinonaktifkan*\n\nUbah enableAutoUpdate ke true di config.js untuk mengaktifkan fitur ini.`, {
        parse_mode: 'Markdown'
      });
      return;
    }

    if (config.githubRepo.includes('NAMA-AKUN')) {
      bot.sendMessage(chatId, `⚠️ *Repository Belum Dikonfigurasi*\n\nPerbarui setting githubRepo di config.js dengan URL repo Anda.\n\nContoh:\nhttps://raw.githubusercontent.com/username/repo/main/index.js`, {
        parse_mode: 'Markdown'
      });
      return;
    }

    // Status awal
    const statusMsg = await bot.sendMessage(chatId, `⏳ *Sedang Mengecek Update...*\n\n🔍 Menghubungi repository...`, {
      parse_mode: 'Markdown'
    });

    // Backup file lama
    const backupPath = `./index.js.backup.${Date.now()}`;
    if (config.backupIndexBefore && fs.existsSync('./index.js')) {
      fs.copyFileSync('./index.js', backupPath);
      console.log(`✅ Backup dibuat: ${backupPath}`);
    }

    // Download file terbaru
    const { data: newCode } = await axios.get(config.githubRepo, {
      timeout: 10000,
      headers: {
        'User-Agent': 'TelegramBot/1.0'
      }
    });

    if (!newCode || newCode.length === 0) {
      bot.editMessageText(`❌ *Update Gagal!*\n\n⚠️ File dari repository kosong atau tidak valid.\n\n🔗 Periksa URL: \`${config.githubRepo}\``, {
        chat_id: chatId,
        message_id: statusMsg.message_id,
        parse_mode: 'Markdown'
      });
      return;
    }

    // Tulis file baru
    fs.writeFileSync('./index.js', newCode);
    console.log('✅ File index.js berhasil diupdate');

    // Update berhasil
    await bot.editMessageText(`✅ *Update Berhasil!*\n\n📋 *Perubahan Diterapkan:*\n• File index.js didownload dari repository\n• Versi terbaru sudah aktif\n• Backup file disimpan\n\n⚠️ *PENTING:*\nBot memerlukan restart untuk menerapkan perubahan.\n\n*Pilihan Restart:*\n1️⃣ Jika menggunakan PM2: \`pm2 restart index\`\n2️⃣ Jika menggunakan screen/tmux: Stop dan start ulang\n3️⃣ Jika menggunakan Always-on: Bot akan restart otomatis\n\n💡 *Catatan:*\nAuto-restart akan dilakukan dalam 5 detik...`, {
        chat_id: chatId,
        message_id: statusMsg.message_id,
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🔄 Restart Sekarang', callback_data: 'force_restart' }],
            [{ text: '⬅️ Kembali', callback_data: 'owner_menu' }]
          ]
        }
      });

    // Kirim notifikasi ke owner
    if (config.ownerUserId && chatId !== config.ownerUserId) {
      bot.sendMessage(config.ownerUserId, `📤 *Update Bot Dilakukan*\n\nUser: ${chatId}\nWaktu: ${new Date().toLocaleString('id-ID')}\nFile: index.js\n\n✅ Update berhasil diterapkan!`, {
        parse_mode: 'Markdown'
      });
    }

    // Auto restart setelah 5 detik
    setTimeout(() => {
      console.log('⏳ Bot akan restart dalam 3 detik...');
      bot.sendMessage(chatId, `🔄 *Bot sedang restart untuk menerapkan update...*\n\n⏳ Tunggu beberapa saat...`, {
        parse_mode: 'Markdown'
      });
      setTimeout(() => {
        process.exit(0); // Restart jika pakai PM2
      }, 3000);
    }, 5000);

  } catch (error) {
    console.error('Error saat update:', error);
    
    let errorMessage = '❌ Update Gagal!';
    if (error.message.includes('ENOTFOUND')) {
      errorMessage = `❌ *Update Gagal!*\n\n⚠️ Tidak bisa menghubungi repository.\n\nPeriksa:\n• Koneksi internet\n• URL repository benar\n• File index.js ada di repo`;
    } else if (error.message.includes('404')) {
      errorMessage = `❌ *Update Gagal!*\n\n⚠️ File tidak ditemukan di repository.\n\nURL: \`${config.githubRepo}\`\n\nPastikan file index.js ada di repo Anda.`;
    } else if (error.message.includes('timeout')) {
      errorMessage = `❌ *Update Gagal!*\n\n⚠️ Koneksi timeout. Repository tidak merespon dalam waktu.\n\nCoba lagi beberapa saat kemudian.`;
    } else {
      errorMessage = `❌ *Update Gagal!*\n\n⚠️ Error: ${error.message}\n\nJika masalah berlanjut, cek log dan hubungi owner.`;
    }

    bot.sendMessage(chatId, errorMessage, {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🔄 Coba Lagi', callback_data: 'check_update' }],
          [{ text: '⬅️ Kembali', callback_data: 'owner_menu' }]
        ]
      }
    });
  }
}

// ========================================
// ERROR HANDLING
// ========================================

bot.on('polling_error', (error) => {
  console.error('Polling error:', error);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

// ========================================
// STARTUP MESSAGE
// ========================================

console.log('🚀 Bot Node.js Panel Creator dimulai!');
console.log(`📦 Token: ${config.botToken.substring(0, 10)}...`);
console.log(`🌐 Domain Panel: ${config.panelDomain}`);
console.log(`📢 Channel: @${config.channelUsername}`);
console.log(`👤 Owner ID: ${config.ownerUserId}`);
console.log(`💾 Database: ${config.databaseFile}`);
console.log(`🟢 Tipe Panel: Node.js`);
console.log('✅ Bot siap menerima perintah!');
