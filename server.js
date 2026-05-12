const express = require("express");
const http = require("http");
const cors = require("cors");
const { Server } = require("socket.io");
const { v4: uuidv4 } = require("uuid");

require("dotenv").config();

const app = express();

app.use(cors());
app.use(express.json());

const server = http.createServer(app);

const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"],
    },
});

const rooms = {};

app.get("/", (req, res) => {
    res.json({
        success: true,
        message: "Streaming server is running",
    });
});

io.on("connection", (socket) => {
    console.log("User connected:", socket.id);

    socket.on("create-room", ({ nickname }, callback) => {
        try {
            const roomId = uuidv4();

            rooms[roomId] = {
                roomId,
                host: socket.id,
                createdAt: new Date(),
                isPlaying: false,
                currentVideo: 0,
                currentTime: 0,

                users: [
                    {
                        socketId: socket.id,
                        nickname,
                    },
                ],

                playlist: [
                    "https://www.youtube.com/watch?v=Z90Ieb8Oj1c",
                    "https://www.youtube.com/watch?v=0HjBH4ZRhq0"
                ],
            };

            socket.join(roomId);

            console.log(`Room created: ${roomId}`);

            callback({
                success: true,
                roomId,
            });

            io.to(roomId).emit("room-data", {
                ...rooms[roomId],
                users: [...rooms[roomId].users],
            });
        } catch (err) {
            console.log(err);

            callback({
                success: false,
                error: "Unable to create room",
            });
        }
    });

    socket.on("join-room", ({ roomId, nickname }, callback) => {
        try {
            const room = rooms[roomId];

            if (!room) {
                return callback({
                    error: "Room not found",
                });
            }

            const alreadyExists = room.users.find(
                (u) => u.socketId === socket.id
            );

            if (!alreadyExists) {
                room.users.push({
                    socketId: socket.id,
                    nickname,
                });
            }

            socket.join(roomId);

            console.log(`${nickname} joined room ${roomId}`);

            io.to(roomId).emit("room-data", {
                ...room,
                users: [...room.users],
            });

            callback({
                success: true,
                room,
            });
        } catch (err) {
            console.log(err);

            callback({
                success: false,
                error: "Unable to join room",
            });
        }
    });

    socket.on("video-action", ({ roomId, action }) => {
        const room = rooms[roomId];

        if (!room) return;
        if (room.host !== socket.id) return;

        switch (action.type) {
            case "PLAY":
                room.isPlaying = true;
                break;

            case "PAUSE":
                room.isPlaying = false;
                break;

            case "NEXT":
                room.currentVideo =
                    (room.currentVideo + 1) % room.playlist.length;

                room.isPlaying = true;
                room.currentTime = 0;

                break;

            case "PREVIOUS":
                room.currentVideo =
                    (room.currentVideo - 1 + room.playlist.length) %
                    room.playlist.length;

                room.isPlaying = true;
                room.currentTime = 0;

                break;

            default:
                break;
        }

        io.to(roomId).emit("room-data", {
            ...room,
            users: [...room.users],
        });
    });

    socket.on("sync-time", ({ roomId, currentTime }) => {
        const room = rooms[roomId];

        if (!room) return;

        if (room.host !== socket.id) return;

        room.currentTime = currentTime;

        socket.to(roomId).emit("sync-time", currentTime);
    });

    socket.on("seek-video", ({ roomId, currentTime }) => {
        const room = rooms[roomId];

        if (!room) return;

        if (room.host !== socket.id) return;

        room.currentTime = currentTime;

        socket.to(roomId).emit("seek-video", currentTime);
    });

    socket.on("transfer-host", ({ roomId, socketId }) => {
        const room = rooms[roomId];

        if (!room) return;

        if (room.host !== socket.id) return;

        const userExists = room.users.find(
            (user) => user.socketId === socketId
        );

        if (!userExists) return;

        room.host = socketId;

        io.to(roomId).emit("room-data", {
            ...room,
            users: [...room.users],
        });

        console.log("Host transferred");
    });

    socket.on("add-video", ({ roomId, videoUrl }) => {
        const room = rooms[roomId];

        if (!room) return;

        if (room.host !== socket.id) return;

        room.playlist.push(videoUrl);

        io.to(roomId).emit("room-data", {
            ...room,
            users: [...room.users],
        });
    });

    socket.on("send-message", ({ roomId, message, sender }) => {
        io.to(roomId).emit("receive-message", {
            id: uuidv4(),
            sender,
            message,
            createdAt: new Date(),
        });
    });

    socket.on("kick-user", ({ roomId, targetSocketId }) => {
        const room = rooms[roomId];

        if (!room) return;

        if (room.host !== socket.id) return;

        room.users = room.users.filter(
            (user) => user.socketId !== targetSocketId
        );

        io.to(targetSocketId).emit("kicked");

        const targetSocket = io.sockets.sockets.get(targetSocketId);

        if (targetSocket) {
            targetSocket.leave(roomId);
        }

        io.to(roomId).emit("room-data", {
            ...room,
            users: [...room.users],
        });

        console.log("User removed from room");
    });

    socket.on("disconnect", () => {
        console.log("User disconnected:", socket.id);

        Object.keys(rooms).forEach((roomId) => {
            const room = rooms[roomId];

            if (!room) return;

            room.users = room.users.filter(
                (user) => user.socketId !== socket.id
            );

            // assign new host
            if (room.host === socket.id) {
                if (room.users.length > 0) {
                    room.host = room.users[0].socketId;

                    console.log("New host assigned");
                }
            }

            if (room.users.length === 0) {
                delete rooms[roomId];

                console.log("Room deleted:", roomId);

                return;
            }

            io.to(roomId).emit("room-data", {
                ...room,
                users: [...room.users],
            });
        });
    });
});

const PORT = process.env.PORT || 5001;

server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});