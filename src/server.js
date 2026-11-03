import { createApp } from './app.js';
import { config } from './config.js';
import { pool } from './db.js';
const server = createApp().listen(config.port, () => console.log(JSON.stringify({ level: 'info', msg: 'listening', port: config.port })));
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => server.close(async () => { await pool.end(); process.exit(0); }));
