#!/usr/bin/env node

const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");
const os = require("os");
const fs = require("fs");
const qrcode = require("qrcode-terminal");
const crypto = require("crypto");
const { exec } = require("child_process");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    maxHttpBufferSize: 1e8 // Allow up to 100MB per chunk just in case
});

const PORT = 3111;

const uploadDir = path.join(os.tmpdir(), 'syncdrop_uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir);
}

let chatHistory = [];
let browserOpened = false; 

app.use(express.static(path.join(__dirname, "public")));
app.use('/uploads', express.static(uploadDir));

function getLocalIP() {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
        for (const iface of interfaces[name]) {
            if (iface.family === 'IPv4' && !iface.internal) {
                return iface.address;
            }
        }
    }
    return '127.0.0.1';
}

function openBrowser(url) {
    const platform = process.platform;
    let command;

    // Build OS-specific commands with strict quote handling
    if (platform === 'win32') {
        command = `start "" "${url}"`; // Windows requires empty quotes for the window title
    } else if (platform === 'darwin') {
        command = `open "${url}"`;     // macOS
    } else {
        command = `xdg-open "${url}"`; // Linux
    }

    // Execute and catch any silent OS-level failures
    exec(command, (error) => {
        if (error) {
            console.log(`\x1b[31m⚠️ OS blocked auto-launch. Please click or open manually: ${url}\x1b[0m`);
        }
    });
}

io.on("connection", (socket) => {
    const clientIp = socket.handshake.address;
    const isLocal = clientIp === '127.0.0.1' || clientIp === '::1' || clientIp.includes('127.0.0.1');

    socket.on("device_ready", () => {
        if (!browserOpened) {
            browserOpened = true; 
            if (!isLocal) {
                console.log('\x1b[36m📱 Remote device connected! Auto-launching PC browser...\x1b[0m');
                openBrowser(`http://localhost:${PORT}`);
            } else {
                console.log('\x1b[36m💻 Local browser active.\x1b[0m');
            }
        }
    });

    socket.emit("history_sync", chatHistory);

    socket.on("new_text", (text) => {
        if (!text || text.trim() === "") return;
        chatHistory.push({ type: 'text', content: text, id: Date.now() });
        io.emit("history_sync", chatHistory);
    });

    // --- DIRECT BINARY STREAMING ---
    socket.on("upload_start", ({ name, size, mimetype }) => {
        const uniqueId = crypto.randomBytes(4).toString('hex');
        const safeName = name.replace(/[^a-zA-Z0-9.-]/g, '_');
        const filename = `${Date.now()}-${uniqueId}-${safeName}`;
        const filepath = path.join(uploadDir, filename);

        socket.uploadState = { 
            filepath, filename, name, mimetype, 
            writeStream: fs.createWriteStream(filepath) 
        };
        socket.emit("upload_ready"); 
    });

    // The callback creates "Backpressure" so the client knows exactly when to send more
    socket.on("upload_chunk", (chunk, callback) => {
        if (socket.uploadState) {
            socket.uploadState.writeStream.write(chunk, () => {
                if (typeof callback === "function") callback();
            });
        }
    });

    socket.on("upload_complete", () => {
        if (socket.uploadState) {
            socket.uploadState.writeStream.end();
            const fileData = {
                type: 'file',
                url: `/uploads/${socket.uploadState.filename}`,
                name: socket.uploadState.name,
                mimetype: socket.uploadState.mimetype,
                id: Date.now()
            };
            chatHistory.push(fileData);
            io.emit('history_sync', chatHistory);
            socket.uploadState = null; 
        }
    });

    socket.on("clear_history", () => {
        chatHistory = [];
        fs.readdir(uploadDir, (err, files) => {
            if (err) return;
            for (const file of files) {
                fs.unlink(path.join(uploadDir, file), err => {});
            }
        });
        io.emit("history_sync", chatHistory);
    });
});

server.listen(PORT, "0.0.0.0", () => {
    const localIP = getLocalIP();
    const networkUrl = `http://${localIP}:${PORT}`;
    const localUrl = `http://localhost:${PORT}`;

    console.clear();
    qrcode.generate(networkUrl, { small: true }, (qrcodeStr) => {
        console.log(qrcodeStr);
        console.log(`PC Access:    ${localUrl}`);
        console.log(`Phone Access: ${networkUrl}`);
        console.log(`PC and phone must be connected to the same network\n`);
        console.log(`\x1b[32m✨ Scan to start sharing files (Browser will open automatically upon connection) \x1b[0m\n`);
    });
});