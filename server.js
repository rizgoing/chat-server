const PORT = process.env.PORT || 3000;
const express = require("express");
const http = require("http");
const socketIo = require("socket.io");
require("dotenv").config();

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: {
    origin:
      process.env.NODE_ENV === "production"
        ? ["https://ваш-домен.onrender.com", "https://ваш-react-клиент.домен"]
        : "*",
    methods: ["GET", "POST"],
  },
});

// Middleware
app.use(express.json());
app.use(express.static("public")); // для будущей клиентской части

// Хранилище активных пользователей и паролей
const activeUsers = new Map(); // socket.id -> {username, room}
const roomPasswords = new Map(); // room -> password

// Проверка пароля комнаты
const authenticateRoom = (room, password) => {
  const savedPassword = roomPasswords.get(room);
  return savedPassword === password;
};

// Socket.io обработчики
io.on("connection", (socket) => {
  console.log("Новое подключение:", socket.id);

  // Создание или присоединение к комнате
  socket.on("join_room", ({ username, room, password }) => {
    // Проверяем, свободна ли комната (максимум 2 человека)
    const roomClients = io.sockets.adapter.rooms.get(room);
    const roomSize = roomClients ? roomClients.size : 0;

    if (roomSize >= 2) {
      socket.emit("room_full", {
        error: "Комната уже заполнена (максимум 2 человека)",
      });
      return;
    }

    // Проверка пароля
    if (!authenticateRoom(room, password)) {
      // Если комната новая, сохраняем пароль
      if (roomSize === 0) {
        roomPasswords.set(room, password);
      } else {
        socket.emit("auth_error", { error: "Неверный пароль" });
        return;
      }
    }

    // Присоединяем к комнате
    socket.join(room);
    activeUsers.set(socket.id, { username, room });

    // Уведомляем участников комнаты
    socket.emit("joined_room", {
      message: `Вы присоединились к комнате ${room}`,
      room,
      username,
    });

    socket.to(room).emit("user_joined", {
      message: `${username} присоединился к чату`,
      username,
    });

    console.log(`${username} присоединился к комнате ${room}`);
  });

  // Обработка сообщений
  socket.on("send_message", (data) => {
    const user = activeUsers.get(socket.id);
    if (user) {
      const messageData = {
        username: user.username,
        message: data.message,
        timestamp: new Date().toISOString(),
      };

      // Отправляем сообщение всем в комнате, включая отправителя
      io.to(user.room).emit("receive_message", messageData);
    }
  });

  // Отключение пользователя
  socket.on("disconnect", () => {
    const user = activeUsers.get(socket.id);
    if (user) {
      // Уведомляем о выходе пользователя
      socket.to(user.room).emit("user_left", {
        message: `${user.username} покинул чат`,
      });

      // Если комната пуста, удаляем пароль
      const roomClients = io.sockets.adapter.rooms.get(user.room);
      if (!roomClients || roomClients.size === 0) {
        roomPasswords.delete(user.room);
      }

      activeUsers.delete(socket.id);
      console.log(`${user.username} отключился`);
    }
  });

  // Проверка состояния комнаты
  socket.on("check_room", ({ room }) => {
    const roomClients = io.sockets.adapter.rooms.get(room);
    const userCount = roomClients ? roomClients.size : 0;
    socket.emit("room_status", { room, userCount });
  });
});

// Маршрут для проверки работы сервера
app.get("/health", (req, res) => {
  res.json({
    status: "online",
    timestamp: new Date().toISOString(),
    activeUsers: activeUsers.size,
  });
});

// Запуск сервера

server.listen(PORT, () => {
  console.log(`🚀 Сервер запущен на порту ${PORT}`);
  console.log(`📡 WebSocket доступен по адресу: http://localhost:${PORT}`);
});
