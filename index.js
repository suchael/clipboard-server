#!/usr/bin/env node

const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");
const os = require("os");
const fs = require("fs");
const qrcode = require("qrcode-terminal");
const multer = require("multer");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = 3111;

// Setup File Storage Area
const uploadDir = path.join(os.tmpdir(), 'syncdrop_uploads');
if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir);
}

const storage = multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, cb) => {
        cb(null, Date.now() + '-' + file.originalname.replace(/\s+/g, '_'));
    }
});
const upload = multer({ storage });

let chatHistory = [];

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

io.on("connection", (socket) => {
    socket.emit("history_sync", chatHistory);

    socket.on("new_text", (text) => {
        if (!text || text.trim() === "") return;
        chatHistory.push({ type: 'text', content: text });
        io.emit("history_sync", chatHistory);
    });

    socket.on("clear_history", () => {
        chatHistory = [];
        // Clear files from temp directory
        fs.readdir(uploadDir, (err, files) => {
            if (err) return;
            for (const file of files) {
                fs.unlink(path.join(uploadDir, file), err => {
                    if (err) console.error(err);
                });
            }
        });
        io.emit("history_sync", chatHistory);
    });
});

// Handle File Uploads via HTTP POST
app.post('/upload', upload.single('file'), (req, res) => {
    if (!req.file) return res.status(400).send('No file uploaded.');
    
    const fileData = {
        type: 'file',
        url: `/uploads/${req.file.filename}`,
        name: req.file.originalname,
        mimetype: req.file.mimetype
    };
    
    chatHistory.push(fileData);
    io.emit('history_sync', chatHistory);
    res.sendStatus(200);
});

server.listen(PORT, "0.0.0.0", () => {
    const localIP = getLocalIP();
    const networkUrl = `http://${localIP}:${PORT}`;
    const localUrl = `http://localhost:${PORT}`;

    console.clear();
    
    // Generate QR Code First
    qrcode.generate(networkUrl, { small: true }, (qrcodeStr) => {
        console.log(qrcodeStr);
        
        // Text outputs strictly beneath the QR code
        console.log(`PC Access:    ${localUrl}`);
        console.log(`Phone Access: ${networkUrl}`);
        console.log(`PC and phone must be connected to the same network`);
        console.log(`Scan to start sharing files`);
        console.log();
    });
});