// PM2 process file:  pm2 start deploy/ecosystem.config.cjs && pm2 save
module.exports = {
  apps: [
    {
      name: 'aa-techno-website',
      script: 'server/index.js',
      cwd: __dirname + '/..',
      instances: 1, // SQLite: keep a single instance
      exec_mode: 'fork',
      env: { NODE_ENV: 'production' },
      max_memory_restart: '300M',
      time: true,
    },
  ],
};
