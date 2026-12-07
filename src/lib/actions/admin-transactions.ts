"use server";

import { revalidatePath } from "next/cache";

import { requireAdmin } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { formatCurrency } from "@/lib/format";

export async function approveDepositAction(transactionId: string) {
  await requireAdmin();

  await prisma.$transaction(async (tx) => {
    const deposit = await tx.transaction.findUnique({ where: { id: transactionId } });
    if (!deposit || deposit.type !== "DEPOSIT" || deposit.status !== "PENDING") return;

    // Claim the pending request before crediting, preventing duplicate credits
    // if two administrators approve it at nearly the same time.
    const claimed = await tx.transaction.updateMany({
      where: { id: deposit.id, type: "DEPOSIT", status: "PENDING" },
      data: { status: "COMPLETED" },
    });
    if (claimed.count !== 1) return;

    await tx.portfolio.update({
      where: { userId: deposit.userId },
      data: {
        cashBalance: { increment: deposit.amount },
        totalDeposited: { increment: deposit.amount },
      },
    });

    await tx.notification.create({
      data: {
        userId: deposit.userId,
        type: "SUCCESS",
        title: "Funding approved",
        message: "Your funding request of " + formatCurrency(deposit.amount) +
          " was approved and credited to your account.",
      },
    });
  });

  revalidatePath("/admin/transactions");
  revalidatePath("/admin");
  revalidatePath("/transactions");
  revalidatePath("/dashboard");
  revalidatePath("/portfolio");
  revalidatePath("/notifications");
}

export async function rejectDepositAction(transactionId: string) {
  await requireAdmin();

  await prisma.$transaction(async (tx) => {
    const deposit = await tx.transaction.findUnique({ where: { id: transactionId } });
    if (!deposit || deposit.type !== "DEPOSIT" || deposit.status !== "PENDING") return;

    const claimed = await tx.transaction.updateMany({
      where: { id: deposit.id, type: "DEPOSIT", status: "PENDING" },
      data: { status: "FAILED" },
    });
    if (claimed.count !== 1) return;

    await tx.notification.create({
      data: {
        userId: deposit.userId,
        type: "WARNING",
        title: "Funding request declined",
        message: "Your funding request of " + formatCurrency(deposit.amount) +
          " was declined by an administrator. Please contact support if you need assistance.",
      },
    });
  });

  revalidatePath("/admin/transactions");
  revalidatePath("/admin");
  revalidatePath("/transactions");
  revalidatePath("/notifications");
}
