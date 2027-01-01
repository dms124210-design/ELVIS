/**
 * SONIC PRO private server configuration.
 * Keep this file on the backend only. Never move it into public/ or commit real secrets.
 * Paste OAuth credentials into the empty strings below.
 */
module.exports = {
  // Canonical public origin used to build OAuth callback URLs.
  siteUrl: 'https://sonicpro-bot.up.railway.app',
  adminEmail: 'affiliateguru547@gmail.com',
  adminNumber: '254726476468',
  githubUsername: 'dms124210-design',
  githubRepository: 'https://github.com/dms124210-design/ELVIS.git',

  oauth: {
    google: {
      clientId: '',
      clientSecret: ''
    },
    github: {
      clientId: 'Ov23livksUKbqfkMID68',
      clientSecret: ''
    }
  }
};
