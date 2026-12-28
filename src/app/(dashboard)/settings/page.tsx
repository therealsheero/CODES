import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { Clock, Settings } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MetricCard } from "@/components/app/metric-card";
import { KitCountOverride } from "@/components/centre/kit-count-override";
import { SettingsForm, type SettingValue } from "@/components/settings/settings-form";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { WalkinManagerDashboard } from "@/components/walkin/manager-dashboard";
import { getAskCentreState } from "@/lib/walkin/india-districts";
import { WalkinPricingSettings } from "@/components/settings/walkin-pricing-settings";
import { getOfficeStates } from "@/lib/office-scope";
import { DistrictCutoffSettings } from "@/components/settings/district-cutoff-settings";
import { BulkWalkinSettings } from "@/components/settings/bulk-walkin-settings";
import { SlaRuleSettings } from "@/components/settings/sla-rule-settings";
import { PreviousReportWindowSettings } from "@/components/settings/previous-report-window-settings";

const settingDefinitions: SettingValue[] = [
  {
    key: "MORNING_REPORT_CUTOFF_TIME",
    label: "Morning Checklist Cutoff",
    value: "11:00",
    description: "After this local time, morning checklist edits should be considered late or locked.",
    type: "time"
  },
  {
    key: "DAILY_REPORT_CUTOFF_TIME",
    label: "EOD Report Cutoff",
    value: "21:00",
    description: "After this local time, EOD reports become read-only according to policy.",
    type: "time"
  }
];

export default async function SettingsPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/login");
  if (session.user.role !== "SUPER_MANAGER" && session.user.role !== "REGIONAL_MANAGER") redirect("/dashboard");
  const isRegional = session.user.role === "REGIONAL_MANAGER";
  const officeStates = isRegional ? await getOfficeStates(session) : undefined;
  const office = isRegional && session.user.officeId ? await prisma.office.findUnique({ where: { id: session.user.officeId }, select: { code: true } }) : null;
  const settingsToLoad = isRegional ? settingDefinitions.map((setting) => ({ ...setting, key: `OFFICE_${office?.code}_${setting.key}` })) : settingDefinitions;

  const reportWindowKey = isRegional ? `OFFICE_${office?.code}_PREVIOUS_REPORT_DAYS` : "PREVIOUS_REPORT_DAYS";
  const [savedSettings, centres, models, serviceProviders, slaRules, reportWindowSetting] = await Promise.all([
    prisma.appSetting.findMany({ where: { key: { in: settingsToLoad.map((setting) => setting.key) } } }),
    prisma.district.findMany({
      where: isRegional ? { state: { in: officeStates } } : {},
      orderBy: { name: "asc" },
      select: { id: true, name: true, state: true, previousReportDays: true, askModelId: true, serviceProviderId: true, operationalKitCount: true, kitCountOverrideReason: true, askModel: { select: { id: true, name: true, code: true, kitCount: true } }, serviceProvider: { select: { id: true, name: true, code: true } } }
    }),
    prisma.aSKModel.findMany({ orderBy: { code: "asc" }, select: { id: true, name: true, code: true, kitCount: true } }),
    prisma.serviceProvider.findMany({ where: { status: "ACTIVE" }, orderBy: { name: "asc" }, select: { id: true, name: true, code: true } }),
    prisma.sLARule.findMany({ where: { status: "ACTIVE", code: { not: "KIT_SYNC_MINIMUM" } }, orderBy: { code: "asc" }, select: { code: true, title: true, timelineHours: true, penaltyAmount: true, penaltyFormula: true } }),
    prisma.appSetting.findMany({ where: { key: { in: [...new Set([reportWindowKey, "PREVIOUS_REPORT_DAYS"])] } }, select: { key: true, value: true } })
  ]);
  const savedMap = new Map(savedSettings.map((setting) => [setting.key, setting.value]));
  const settings = settingsToLoad.map((setting) => ({ ...setting, value: savedMap.get(setting.key) ?? setting.value }));

  const walkinCentres = centres.map((centre) => ({ id: centre.id, name: centre.name, modelCode: centre.askModel.code, previousReportDays: centre.previousReportDays, state: centre.state || getAskCentreState(centre.name) || "Uttar Pradesh" }));
  const reportWindowValues = new Map(reportWindowSetting.map((setting) => [setting.key, Number(setting.value)]));
  const reportWindowDays = reportWindowValues.get(reportWindowKey) ?? reportWindowValues.get("PREVIOUS_REPORT_DAYS") ?? 1;
  const reportWindowScope = isRegional ? `${office?.code.replaceAll("_", " ")} default` : "Global default";
  const editableSlaRules = slaRules.map((rule) => ({ ...rule, penaltyAmount: rule.penaltyAmount === null ? null : Number(rule.penaltyAmount) }));
  if (isRegional) return <div className="space-y-6"><h2 className="text-2xl font-bold">{office?.code.replaceAll("_", " ")} Settings</h2><section className="space-y-3 rounded-xl border border-violet-200 bg-violet-50/60 p-4"><div><h3 className="text-lg font-bold">ASK model and operational kits</h3><p className="text-sm text-muted-foreground">Select a state and ASK to update the model, service provider, and operational kit count in this office scope.</p></div><KitCountOverride centres={centres} models={models} serviceProviders={serviceProviders} allowedStates={officeStates} /></section><section className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/50 p-4"><div><h3 className="text-lg font-bold">Walk-in booking settings</h3></div><BulkWalkinSettings centres={walkinCentres} allowedStates={officeStates} /><WalkinManagerDashboard districts={walkinCentres} selectedDistrictId="ALL" isSuperManager settingsOnly allowedStates={officeStates} /></section><Card className="border-sky-200 bg-sky-50/40"><CardHeader><CardTitle>Operational Configuration</CardTitle></CardHeader><CardContent><DistrictCutoffSettings centres={walkinCentres} allowedStates={officeStates} /></CardContent></Card><Card className="border-rose-200 bg-rose-50/40"><CardHeader><CardTitle>Global penalty SLA rules</CardTitle></CardHeader><CardContent><SlaRuleSettings rules={editableSlaRules} /></CardContent></Card><Card className="border-amber-200 bg-amber-50/40"><CardHeader><CardTitle>Previous report entry and correction window</CardTitle></CardHeader><CardContent><PreviousReportWindowSettings centres={walkinCentres} allowedStates={officeStates} globalDays={Number.isInteger(reportWindowDays) ? reportWindowDays : 1} scopeLabel={reportWindowScope} /></CardContent></Card></div>;
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold">Settings</h2>
        <p className="text-sm text-muted-foreground">Configure the cutoffs that directly lock Morning and EOD submissions.</p>
      </div>
      <section className="grid gap-4 md:grid-cols-3">
        <MetricCard title="Tracked Settings" value={settings.length} helper="Implemented controls" icon={Settings} />
        <MetricCard title="Morning Cutoff" value={settings.find((setting) => setting.key === "MORNING_REPORT_CUTOFF_TIME")?.value ?? "11:00"} helper="Checklist policy" icon={Clock} />
        <MetricCard title="EOD Cutoff" value={settings.find((setting) => setting.key === "DAILY_REPORT_CUTOFF_TIME")?.value ?? "21:00"} helper="Daily report policy" icon={Clock} />
      </section>
      <section className="space-y-3 rounded-xl border border-violet-200 bg-violet-50/60 p-4">
        <div><h3 className="text-lg font-bold">ASK model and operational kits</h3><p className="text-sm text-muted-foreground">Select a centre to update its ASK model, service provider, and operational kit count.</p></div>
        <KitCountOverride centres={centres} models={models} serviceProviders={serviceProviders} />
      </section>
      <section className="space-y-3 rounded-xl border border-sky-200 bg-sky-50/50 p-4">
        <div><h3 className="text-lg font-bold">Walk-in booking settings</h3><p className="text-sm text-muted-foreground">Select an ASK, then configure its booking rules and slot schedule.</p></div>
        <BulkWalkinSettings centres={walkinCentres} />
        <WalkinManagerDashboard districts={walkinCentres} selectedDistrictId="ALL" isSuperManager settingsOnly />
      </section>
      <WalkinPricingSettings />
      <Card className="border-sky-200 bg-sky-50/40">
        <CardHeader>
          <CardTitle>Default Operational Configuration</CardTitle>
        </CardHeader>
        <CardContent>
          <SettingsForm settings={settings} />
        </CardContent>
      </Card>
      <Card className="border-rose-200 bg-rose-50/40"><CardHeader><CardTitle>Global penalty SLA rules</CardTitle></CardHeader><CardContent><SlaRuleSettings rules={editableSlaRules} /></CardContent></Card>
      <Card className="border-amber-200 bg-amber-50/40"><CardHeader><CardTitle>Previous report entry and correction window</CardTitle></CardHeader><CardContent><PreviousReportWindowSettings centres={walkinCentres} globalDays={Number.isInteger(reportWindowDays) ? reportWindowDays : 1} scopeLabel={reportWindowScope} /></CardContent></Card>
      <Card className="border-sky-200 bg-sky-50/40">
        <CardHeader><CardTitle>ASK-specific cutoff settings</CardTitle></CardHeader>
        <CardContent><DistrictCutoffSettings centres={walkinCentres} /></CardContent>
      </Card>
    </div>
  );
}
