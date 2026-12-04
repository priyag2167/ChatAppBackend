import "dotenv/config";
import { disconnectPrisma, prisma } from "../prisma/client";
import { hashPassword } from "../utils/password";

async function seed() {
  const passwordHash = await hashPassword("Password123!");

  const users = [
    {
      name: "Priyag Panchal",
      email: "priyag@chatapp.dev",
      phone: "+919876543210",
      about: "Building real-time apps 🚀",
    },
    {
      name: "Rahul Sharma",
      email: "rahul@chatapp.dev",
      phone: "+919876543211",
      about: "Available for a quick chat",
    },
    {
      name: "Aanya Patel",
      email: "aanya@chatapp.dev",
      phone: "+919876543212",
      about: "Coffee & code ☕",
    },
  ];

  const createdUsers = [];
  for (const user of users) {
    const record = await prisma.user.upsert({
      where: { email: user.email },
      update: { name: user.name, about: user.about },
      create: {
        ...user,
        passwordHash,
      },
    });
    createdUsers.push(record);
  }

  const [priyag, rahul] = createdUsers;
  const sortedIds = [priyag.id, rahul.id].sort();
  const directKey = sortedIds.join(":");

  const conversation = await prisma.conversation.upsert({
    where: { directKey },
    update: {},
    create: {
      type: "DIRECT",
      directKey,
      createdById: priyag.id,
      members: {
        create: sortedIds.map((userId) => ({ userId })),
      },
    },
  });

  const existingMessageCount = await prisma.message.count({
    where: { conversationId: conversation.id },
  });

  if (existingMessageCount === 0) {
    const msg1 = await prisma.message.create({
      data: {
        conversationId: conversation.id,
        senderId: priyag.id,
        clientMessageId: "seed-msg-1",
        text: "Hey Rahul! Welcome to ChatApp.",
        receipts: {
          create: {
            userId: rahul.id,
            status: "READ",
            deliveredAt: new Date(),
            readAt: new Date(),
          },
        },
      },
    });

    const msg2 = await prisma.message.create({
      data: {
        conversationId: conversation.id,
        senderId: rahul.id,
        clientMessageId: "seed-msg-2",
        text: "Hey Priyag! Real-time messaging and receipts are working smoothly.",
        receipts: {
          create: {
            userId: priyag.id,
            status: "DELIVERED",
            deliveredAt: new Date(),
          },
        },
      },
    });

    await prisma.conversation.update({
      where: { id: conversation.id },
      data: { lastMessageAt: msg2.createdAt ?? msg1.createdAt },
    });
  }

  console.log("Seed completed successfully.");
}

seed()
  .catch((error) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });
