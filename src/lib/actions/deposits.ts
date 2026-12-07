"use server";

import { revalidatePath } from "next/cache";

import { requireUser } from "@/lib/authz";
import { prisma } from "@/lib/prisma";
import { depositSchema } from "@/lib/validation/investment";
import { generateReference } from "@/lib/format";
import { PLATFORM_SETTING_KEYS } from "@/lib/constants";
import type { FormState } from "@/lib/actions/auth";

export async function requestDepositAction(
  _prevState: FormState,
  formData: FormData
): Promise<FormState> {
  const user = await requireUser();

  const parsed = depositSchema.safeParse({ amount: formData.get("amount") });
  if (!parsed.success) {
    return { fieldErrors: parsed.error.flatten().fieldErrors };
  }

  const prefixSetting = await prisma.platformSetting.findUnique({
    where: { key: PLATFORM_SETTING_KEYS.DEPOSIT_REFERENCE_PREFIX },
  });
  const reference = generateReference(prefixSetting?.value ?? "DEP");

  const adminUsers = await prisma.user.findMany({
    where: { isActive: true, role: { name: "ADMIN" } },
    select: { id: true },
  });

  await prisma.$transaction(async (tx) => {
    await tx.transaction.create({
      data: {
        userId: user.id,
        type: "DEPOSIT",
        status: "PENDING",
        amount: parsed.data.amount,
        reference,
        description: "Funding request awaiting administrator review",
      },
    });

    await tx.notification.create({
      data: {
        userId: user.id,
        type: "INFO",
        title: "Funding request submitted",
        message: "Your funding request of $" + parsed.data.amount.toLocaleString() +
          " (ref " + reference + ") is pending administrator review.",
      },
    });

    if (adminUsers.length > 0) {
      await tx.notification.createMany({
        data: adminUsers.map((admin) => ({
          userId: admin.id,
          type: "WARNING" as const,
          title: "New funding request",
          message: user.name + " (" + user.email + ") requested " +
            parsed.data.amount.toLocaleString() + " USD. Reference: " + reference +
            ". Review it in Transactions & Deposits.",
        })),
      });
    }
  });

  revalidatePath("/deposit");
  revalidatePath("/transactions");
  revalidatePath("/admin/transactions");
  revalidatePath("/notifications");

  return { success: true };
}
