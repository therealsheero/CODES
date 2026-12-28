import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { z } from "zod";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { canAccessDistrict } from "@/lib/rbac";

const schema = z.object({
  districtId: z.string().min(1),
  modelId: z.string().min(1),
  serviceProviderId: z.string().min(1).nullable().optional(),
  kitCount: z.number().int().min(1).max(1000).nullable(),
  reason: z.string().trim().max(500).optional(),
});

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.user.role !== "SUPER_MANAGER" && session.user.role !== "REGIONAL_MANAGER") return NextResponse.json({ error: "Only an office manager can change the ASK model or operational kit count" }, { status: 403 });

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  const { districtId, modelId, serviceProviderId, kitCount, reason } = parsed.data;
  if (!await canAccessDistrict(session, districtId)) return NextResponse.json({ error: "ASK centre is outside your office scope" }, { status: 403 });

  const [district, model, serviceProvider] = await Promise.all([
    prisma.district.findUnique({ where: { id: districtId }, select: { operationalKitCount: true, askModelId: true, serviceProviderId: true, askModel: { select: { code: true, kitCount: true } }, serviceProvider: { select: { name: true } } } }),
    prisma.aSKModel.findUnique({ where: { id: modelId }, select: { id: true, code: true, kitCount: true } }),
    serviceProviderId ? prisma.serviceProvider.findUnique({ where: { id: serviceProviderId }, select: { id: true, name: true, status: true } }) : Promise.resolve(null),
  ]);
  if (!district) return NextResponse.json({ error: "ASK centre not found" }, { status: 404 });
  if (!model) return NextResponse.json({ error: "ASK model not found" }, { status: 404 });
  if (serviceProviderId && (!serviceProvider || serviceProvider.status !== "ACTIVE")) return NextResponse.json({ error: "Service provider not found" }, { status: 404 });

  const modelKitCount = model.kitCount;
  const minimum = Math.ceil(modelKitCount * 0.75);
  if (kitCount !== null && kitCount < minimum) return NextResponse.json({ error: `Operational kit count cannot be less than ${minimum} for Model ${model.code}` }, { status: 400 });
  if (kitCount !== null && kitCount < modelKitCount && (!reason || reason.length < 5)) return NextResponse.json({ error: "Enter the RO approval reference or reason (at least 5 characters)" }, { status: 400 });

  const previousKitCount = district.operationalKitCount ?? district.askModel.kitCount;
  const operationalKitCount = kitCount === modelKitCount ? null : kitCount;
  const nextServiceProviderId = serviceProviderId === undefined ? district.serviceProviderId : serviceProviderId;
  const saved = await prisma.$transaction(async (tx) => {
    const updated = await tx.district.update({
      where: { id: districtId },
      data: {
        askModelId: model.id,
        ...(serviceProviderId !== undefined ? { serviceProviderId } : {}),
        operationalKitCount,
        kitCountOverrideReason: operationalKitCount !== null && operationalKitCount < modelKitCount ? reason || null : null,
      },
    });
    if (previousKitCount !== (operationalKitCount ?? modelKitCount) || district.askModelId !== model.id || district.serviceProviderId !== nextServiceProviderId) {
      await tx.auditLog.create({
        data: {
          actorId: session.user.id,
          action: "ASK_MODEL_OR_OPERATIONAL_KIT_COUNT_CHANGED",
          entity: "District",
          entityId: districtId,
          metadata: {
            previousModelId: district.askModelId,
            modelId: model.id,
            previousModelCode: district.askModel.code,
            modelCode: model.code,
            previousServiceProviderId: district.serviceProviderId,
            serviceProviderId: nextServiceProviderId,
            previousServiceProviderName: district.serviceProvider?.name ?? null,
            serviceProviderName: serviceProviderId === undefined ? (district.serviceProvider?.name ?? null) : (serviceProvider?.name ?? null),
            previousKitCount,
            operationalKitCount: operationalKitCount ?? modelKitCount,
            modelKitCount,
            minimumAllowed: minimum,
            reason: reason || null,
          },
        },
      });
    }
    return updated;
  });

  return NextResponse.json({ operationalKitCount: saved.operationalKitCount ?? modelKitCount, modelKitCount, modelId: saved.askModelId, serviceProviderId: saved.serviceProviderId, minimumAllowed: minimum });
}
