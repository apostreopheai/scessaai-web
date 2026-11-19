
const { FieldValue } = require("firebase-admin/firestore");

const TIME_ZONE = "Asia/Kolkata";

const FREE_PLAN = {
  monthlyMessages: 30000,
  messagesPerChat: 1000,
  fallbackMessagesPerDay: 1000,
  uploadsPerDay: 15,
  imagesPerDay: 25,
  videosPerDay: 5,
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const RESOURCE_LIMITS = {
  upload: {
    field: "uploadCount",
    limit: FREE_PLAN.uploadsPerDay,
  },
  image: {
    field: "imageCount",
    limit: FREE_PLAN.imagesPerDay,
  },
  video: {
    field: "videoCount",
    limit: FREE_PLAN.videosPerDay,
  },
};

class UsageError extends Error {
  constructor(status, message, code) {
    super(message);
    this.name = "UsageError";
    this.status = status;
    this.code = code;
  }
}

function getDateKeys(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  );

  const year = values.year;
  const month = values.month;
  const day = values.day;

  return {
    year,
    month,
    day,
    monthKey: `${year}-${month}`,
    dayKey: `${year}-${month}-${day}`,
  };
}

function getRecentDateKeys(todayKey, count = 30) {
  const [year, month, day] = todayKey
    .split("-")
    .map(Number);

  const keys = [];

  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const date = new Date(
      Date.UTC(year, month - 1, day - offset),
    );

    keys.push(
      [
        date.getUTCFullYear(),
        String(date.getUTCMonth() + 1).padStart(2, "0"),
        String(date.getUTCDate()).padStart(2, "0"),
      ].join("-"),
    );
  }

  return keys;
}

function readCount(snapshot, field) {
  if (!snapshot.exists) return 0;

  const value = snapshot.data()?.[field];

  return Number.isSafeInteger(value) && value >= 0
    ? value
    : 0;
}

function getUserUsageCollections(db, uid) {
  const userRef = db.collection("users").doc(uid);

  return {
    userRef,
    months: userRef.collection("usageMonths"),
    days: userRef.collection("usageDays"),
    chats: userRef.collection("chatUsage"),
    events: userRef.collection("usageEvents"),
  };
}

function createUsageErrorResponse(res, error) {
  if (error instanceof UsageError) {
    return res.status(error.status).json({
      success: false,
      error: error.message,
      code: error.code,
    });
  }

  console.error(
    "Usage metering failed:",
    error?.code || error?.message,
  );

  return res.status(500).json({
    success: false,
    error: "Could not process account usage.",
    code: "USAGE_METERING_FAILED",
  });
}

// ========================================================
// CHAT MESSAGE RESERVATION
//
// One request = one NEW user message.
// Previous conversation history is not counted again.
// ========================================================

async function reserveChatMessage(
  db,
  uid,
  chatId,
  messageId,
) {
  if (
    !UUID_PATTERN.test(chatId) ||
    !UUID_PATTERN.test(messageId)
  ) {
    throw new UsageError(
      400,
      "A valid chat ID and message ID are required.",
      "INVALID_USAGE_ID",
    );
  }

  const date = getDateKeys();

  const collections = getUserUsageCollections(db, uid);

  const chatRef = collections.chats.doc(chatId);
  const monthRef = collections.months.doc(date.monthKey);
  const dayRef = collections.days.doc(date.dayKey);
  const eventRef = collections.events.doc(messageId);

  return db.runTransaction(async (transaction) => {
    const [
      eventSnapshot,
      chatSnapshot,
      monthSnapshot,
      daySnapshot,
    ] = await Promise.all([
      transaction.get(eventRef),
      transaction.get(chatRef),
      transaction.get(monthRef),
      transaction.get(dayRef),
    ]);

    if (eventSnapshot.exists) {
      throw new UsageError(
        409,
        "This message has already been submitted.",
        "MESSAGE_ALREADY_RECORDED",
      );
    }

    const chatCount = readCount(
      chatSnapshot,
      "messageCount",
    );

    if (chatCount >= FREE_PLAN.messagesPerChat) {
      throw new UsageError(
        409,
        "This chat has reached its 1,000-message limit. Start a new chat to continue.",
        "CHAT_MESSAGE_LIMIT_REACHED",
      );
    }

    const monthlyCount = readCount(
      monthSnapshot,
      "monthlyMessageCount",
    );

    const totalMonthlyCount = readCount(
      monthSnapshot,
      "totalMessageCount",
    );

    const fallbackCount = readCount(
      daySnapshot,
      "fallbackMessageCount",
    );

    const billingSource =
      monthlyCount < FREE_PLAN.monthlyMessages
        ? "MONTHLY"
        : "DAILY_FALLBACK";

    if (
      billingSource === "DAILY_FALLBACK" &&
      fallbackCount >= FREE_PLAN.fallbackMessagesPerDay
    ) {
      throw new UsageError(
        429,
        "Today's additional 1,000-message allowance has been used. It resets at midnight.",
        "DAILY_MESSAGE_LIMIT_REACHED",
      );
    }

    const nextChatCount = chatCount + 1;

    transaction.set(
      chatRef,
      {
        messageCount: nextChatCount,
        createdAt:
          chatSnapshot.data()?.createdAt ||
          FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

    transaction.set(
      monthRef,
      {
        month: date.monthKey,
        monthlyMessageCount:
          monthlyCount +
          (billingSource === "MONTHLY" ? 1 : 0),
        totalMessageCount: totalMonthlyCount + 1,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

    transaction.set(
      dayRef,
      {
        date: date.dayKey,
        messageCount:
          readCount(daySnapshot, "messageCount") + 1,
        fallbackMessageCount:
          fallbackCount +
          (billingSource === "DAILY_FALLBACK" ? 1 : 0),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

    transaction.create(eventRef, {
      type: "CHAT_MESSAGE",
      chatId,
      monthKey: date.monthKey,
      dayKey: date.dayKey,
      billingSource,
      status: "PENDING",
      createdAt: FieldValue.serverTimestamp(),
    });

    return {
      chatMessageCount: nextChatCount,
      chatMessagesRemaining:
        FREE_PLAN.messagesPerChat - nextChatCount,
      billingSource,
      monthlyMessagesUsed:
        monthlyCount +
        (billingSource === "MONTHLY" ? 1 : 0),
      monthlyMessagesRemaining: Math.max(
        0,
        FREE_PLAN.monthlyMessages -
          monthlyCount -
          (billingSource === "MONTHLY" ? 1 : 0),
      ),
      dailyFallbackMessagesUsed:
        fallbackCount +
        (billingSource === "DAILY_FALLBACK" ? 1 : 0),
    };
  });
}

// ========================================================
// MARK A CHAT MESSAGE AS SUCCESSFUL
// ========================================================

async function completeChatMessage(db, uid, messageId) {
  const collections = getUserUsageCollections(db, uid);
  const eventRef = collections.events.doc(messageId);

  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(eventRef);

    if (!snapshot.exists) {
      throw new Error("USAGE_EVENT_NOT_FOUND");
    }

    if (snapshot.data()?.status !== "PENDING") {
      return;
    }

    transaction.update(eventRef, {
      status: "COMPLETED",
      completedAt: FieldValue.serverTimestamp(),
    });
  });
}

// ========================================================
// ROLL BACK A FAILED CHAT REQUEST
// Failed provider requests do not consume message allowance.
// ========================================================

async function rollbackChatMessage(db, uid, messageId) {
  const collections = getUserUsageCollections(db, uid);
  const eventRef = collections.events.doc(messageId);

  await db.runTransaction(async (transaction) => {
    const eventSnapshot = await transaction.get(eventRef);

    if (
      !eventSnapshot.exists ||
      eventSnapshot.data()?.status !== "PENDING"
    ) {
      return;
    }

    const event = eventSnapshot.data();

    const chatRef = collections.chats.doc(event.chatId);
    const monthRef = collections.months.doc(event.monthKey);
    const dayRef = collections.days.doc(event.dayKey);

    const [
      chatSnapshot,
      monthSnapshot,
      daySnapshot,
    ] = await Promise.all([
      transaction.get(chatRef),
      transaction.get(monthRef),
      transaction.get(dayRef),
    ]);

    const monthlyCount = readCount(
      monthSnapshot,
      "monthlyMessageCount",
    );

    const totalMonthlyCount = readCount(
      monthSnapshot,
      "totalMessageCount",
    );

    const dailyCount = readCount(
      daySnapshot,
      "messageCount",
    );

    const fallbackCount = readCount(
      daySnapshot,
      "fallbackMessageCount",
    );

    transaction.set(
      chatRef,
      {
        messageCount: Math.max(
          0,
          readCount(chatSnapshot, "messageCount") - 1,
        ),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

    transaction.set(
      monthRef,
      {
        totalMessageCount: Math.max(
          0,
          totalMonthlyCount - 1,
        ),
        monthlyMessageCount:
          event.billingSource === "MONTHLY"
            ? Math.max(0, monthlyCount - 1)
            : monthlyCount,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

    transaction.set(
      dayRef,
      {
        messageCount: Math.max(0, dailyCount - 1),
        fallbackMessageCount:
          event.billingSource === "DAILY_FALLBACK"
            ? Math.max(0, fallbackCount - 1)
            : fallbackCount,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

    transaction.delete(eventRef);
  });
}

// ========================================================
// DAILY UPLOAD / IMAGE / VIDEO METERING
//
// Call this endpoint when a media operation is accepted.
// ========================================================

async function consumeDailyResource(
  db,
  uid,
  resource,
  chatId,
  eventId,
  quantity = 1,
) {
  const config = RESOURCE_LIMITS[resource];

  if (!config) {
    throw new UsageError(
      400,
      "Unsupported usage resource.",
      "INVALID_USAGE_RESOURCE",
    );
  }

  if (
    !UUID_PATTERN.test(chatId) ||
    !UUID_PATTERN.test(eventId)
  ) {
    throw new UsageError(
      400,
      "A valid chat ID and event ID are required.",
      "INVALID_USAGE_ID",
    );
  }

  if (
    !Number.isSafeInteger(quantity) ||
    quantity < 1 ||
    quantity > config.limit
  ) {
    throw new UsageError(
      400,
      "Invalid usage quantity.",
      "INVALID_USAGE_QUANTITY",
    );
  }

  const date = getDateKeys();

  const collections = getUserUsageCollections(db, uid);

  const dayRef = collections.days.doc(date.dayKey);
  const chatRef = collections.chats.doc(chatId);
  const eventRef = collections.events.doc(
    `media_${resource}_${eventId}`,
  );

  return db.runTransaction(async (transaction) => {
    const [
      eventSnapshot,
      daySnapshot,
      chatSnapshot,
    ] = await Promise.all([
      transaction.get(eventRef),
      transaction.get(dayRef),
      transaction.get(chatRef),
    ]);

    if (eventSnapshot.exists) {
      throw new UsageError(
        409,
        "This usage operation has already been recorded.",
        "USAGE_EVENT_ALREADY_RECORDED",
      );
    }

    const chatCount = readCount(
      chatSnapshot,
      "messageCount",
    );

    if (
      chatCount >= FREE_PLAN.messagesPerChat &&
      (resource === "upload" || resource === "image")
    ) {
      throw new UsageError(
        409,
        "File uploads and image generation are unavailable in a chat that has reached its message limit. Start a new chat.",
        "CHAT_MEDIA_LIMIT_REACHED",
      );
    }

    const currentCount = readCount(
      daySnapshot,
      config.field,
    );

    if (currentCount + quantity > config.limit) {
      throw new UsageError(
        429,
        `The daily ${resource} limit has been reached.`,
        `DAILY_${resource.toUpperCase()}_LIMIT_REACHED`,
      );
    }

    const nextCount = currentCount + quantity;

    transaction.set(
      dayRef,
      {
        date: date.dayKey,
        [config.field]: nextCount,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );

    transaction.create(eventRef, {
      type: "MEDIA_USAGE",
      resource,
      chatId,
      quantity,
      dayKey: date.dayKey,
      createdAt: FieldValue.serverTimestamp(),
    });

    return {
      resource,
      used: nextCount,
      limit: config.limit,
      remaining: config.limit - nextCount,
      resetsAt: "00:00 Asia/Kolkata",
    };
  });
}

// ========================================================
// BUILD THE USAGE DASHBOARD SNAPSHOT
// ========================================================

async function getUsageSnapshot(db, uid, chatId = null) {
  const date = getDateKeys();

  const collections = getUserUsageCollections(db, uid);

  const monthRef = collections.months.doc(date.monthKey);
  const dayRef = collections.days.doc(date.dayKey);

  const chatRef =
    typeof chatId === "string" && UUID_PATTERN.test(chatId)
      ? collections.chats.doc(chatId)
      : null;

  const historyKeys = getRecentDateKeys(date.dayKey, 30);

  const historyRefs = historyKeys.map((key) =>
    collections.days.doc(key),
  );

  const [
    monthSnapshot,
    daySnapshot,
    chatSnapshot,
    historySnapshots,
  ] = await Promise.all([
    monthRef.get(),
    dayRef.get(),
    chatRef ? chatRef.get() : Promise.resolve(null),
    Promise.all(historyRefs.map((ref) => ref.get())),
  ]);

  const monthlyUsed = readCount(
    monthSnapshot,
    "monthlyMessageCount",
  );

  const totalMonthlyMessages = readCount(
    monthSnapshot,
    "totalMessageCount",
  );

  const monthlyRemaining = Math.max(
    0,
    FREE_PLAN.monthlyMessages - monthlyUsed,
  );

  const monthlyExhausted = monthlyRemaining === 0;

  const todayMessages = readCount(
    daySnapshot,
    "messageCount",
  );

  const fallbackUsed = readCount(
    daySnapshot,
    "fallbackMessageCount",
  );

  const uploadsUsed = readCount(
    daySnapshot,
    "uploadCount",
  );

  const imagesUsed = readCount(
    daySnapshot,
    "imageCount",
  );

  const videosUsed = readCount(
    daySnapshot,
    "videoCount",
  );

  const chatUsed = readCount(
    chatSnapshot,
    "messageCount",
  );

  const dailyHistory = historySnapshots.map(
    (snapshot, index) => {
      const data = snapshot.exists ? snapshot.data() : {};

      return {
        date: historyKeys[index],
        messages: readCount(snapshot, "messageCount"),
        fallbackMessages: readCount(
          snapshot,
          "fallbackMessageCount",
        ),
        uploads: readCount(snapshot, "uploadCount"),
        images: readCount(snapshot, "imageCount"),
        videos: readCount(snapshot, "videoCount"),
      };
    },
  );

  return {
    plan: "FREE",
    timezone: TIME_ZONE,
    month: date.monthKey,

    monthly: {
      limit: FREE_PLAN.monthlyMessages,
      used: monthlyUsed,
      remaining: monthlyRemaining,
      totalMessages: totalMonthlyMessages,
      exhausted: monthlyExhausted,
    },

    fallback: {
      active: monthlyExhausted,
      dailyLimit: FREE_PLAN.fallbackMessagesPerDay,
      usedToday: fallbackUsed,
      remainingToday: Math.max(
        0,
        FREE_PLAN.fallbackMessagesPerDay - fallbackUsed,
      ),
    },

    chat: {
      id: chatId || null,
      limit: FREE_PLAN.messagesPerChat,
      used: chatSnapshot ? chatUsed : 0,
      remaining: Math.max(
        0,
        FREE_PLAN.messagesPerChat - chatUsed,
      ),
      exhausted:
        Boolean(chatSnapshot) &&
        chatUsed >= FREE_PLAN.messagesPerChat,
    },

    daily: {
      date: date.dayKey,
      messages: todayMessages,

      uploads: {
        limit: FREE_PLAN.uploadsPerDay,
        used: uploadsUsed,
        remaining: Math.max(
          0,
          FREE_PLAN.uploadsPerDay - uploadsUsed,
        ),
      },

      images: {
        limit: FREE_PLAN.imagesPerDay,
        used: imagesUsed,
        remaining: Math.max(
          0,
          FREE_PLAN.imagesPerDay - imagesUsed,
        ),
      },

      videos: {
        limit: FREE_PLAN.videosPerDay,
        used: videosUsed,
        remaining: Math.max(
          0,
          FREE_PLAN.videosPerDay - videosUsed,
        ),
      },

      resetsAt: "00:00 Asia/Kolkata",
    },

    history: dailyHistory,

    billing: {
      topUpsEnabled: false,
      reason: "PAYMENT_PROVIDER_NOT_CONFIGURED",
    },
  };
}

// ========================================================
// REGISTER USAGE API ROUTES
// ========================================================

function registerUsageRoutes(
  app,
  {
    requireFirebaseUser,
    getFirebaseDb,
  },
) {
  if (
    !app ||
    typeof requireFirebaseUser !== "function" ||
    typeof getFirebaseDb !== "function"
  ) {
    throw new Error(
      "Usage metering route dependencies are missing.",
    );
  }

  // GET /api/usage
  app.get(
    "/api/usage",
    requireFirebaseUser,
    async (req, res) => {
      const chatId =
        typeof req.query.chatId === "string"
          ? req.query.chatId
          : null;

      if (chatId && !UUID_PATTERN.test(chatId)) {
        return new UsageError(
          400,
          "Invalid chat ID.",
          "INVALID_USAGE_ID",
        );
      }

      try {
        const usage = await getUsageSnapshot(
          getFirebaseDb(),
          req.user.uid,
          chatId,
        );

        return res.status(200).json({
          success: true,
          usage,
        });
      } catch (error) {
        return createUsageErrorResponse(res, error);
      }
    },
  );

  // POST /api/usage/consume
  // Used by upload, image generation and video generation.
  app.post(
    "/api/usage/consume",
    requireFirebaseUser,
    async (req, res) => {
      const resource = req.body?.resource;
      const chatId = req.body?.chatId;
      const eventId = req.body?.eventId;
      const quantity = req.body?.quantity ?? 1;

      try {
        const result = await consumeDailyResource(
          getFirebaseDb(),
          req.user.uid,
          resource,
          chatId,
          eventId,
          quantity,
        );

        return res.status(200).json({
          success: true,
          usage: result,
        });
      } catch (error) {
        return createUsageErrorResponse(res, error);
      }
    },
  );

  return {
    reserveChatMessage: (uid, chatId, messageId) =>
      reserveChatMessage(
        getFirebaseDb(),
        uid,
        chatId,
        messageId,
      ),

    completeChatMessage: (uid, messageId) =>
      completeChatMessage(
        getFirebaseDb(),
        uid,
        messageId,
      ),

    rollbackChatMessage: (uid, messageId) =>
      rollbackChatMessage(
        getFirebaseDb(),
        uid,
        messageId,
      ),

    consumeDailyResource: (
      uid,
      resource,
      chatId,
      eventId,
      quantity,
    ) =>
      consumeDailyResource(
        getFirebaseDb(),
        uid,
        resource,
        chatId,
        eventId,
        quantity,
      ),
  };
}

module.exports = registerUsageRoutes;
