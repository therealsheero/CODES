"use client";

import { useState } from "react";
import { appUrl } from "@/lib/app-url";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { INDIAN_STATES } from "@/lib/walkin/constants";

type ModelOption = { id: string; name: string; code: string; kitCount: number };
type ProviderOption = { id: string; name: string; code: string };
type CentreOption = {
  id: string;
  name: string;
  state: string;
  askModelId: string;
  askModel: ModelOption;
  serviceProviderId: string | null;
  serviceProvider: ProviderOption | null;
  operationalKitCount: number | null;
  kitCountOverrideReason: string | null;
};

export function KitCountOverride({ centres: initialCentres, models, serviceProviders, allowedStates = INDIAN_STATES }: { centres: CentreOption[]; models: ModelOption[]; serviceProviders: ProviderOption[]; allowedStates?: readonly string[] }) {
  const [centres, setCentres] = useState(initialCentres);
  const [state, setState] = useState(centres[0]?.state ?? "");
  const stateCentres = centres.filter((item) => item.state === state);
  const [districtId, setDistrictId] = useState(stateCentres[0]?.id ?? "");
  const activeDistrictId = stateCentres.some((item) => item.id === districtId) ? districtId : stateCentres[0]?.id ?? "";
  const centre = centres.find((item) => item.id === activeDistrictId);

  function onSaved(result: { modelId: string; serviceProviderId: string | null; operationalKitCount: number; modelKitCount: number }, model: ModelOption, provider: ProviderOption | null, reason: string) {
    setCentres((current) => current.map((item) => item.id !== activeDistrictId ? item : {
      ...item,
      askModelId: model.id,
      askModel: model,
      serviceProviderId: provider?.id ?? null,
      serviceProvider: provider,
      operationalKitCount: result.operationalKitCount === result.modelKitCount ? null : result.operationalKitCount,
      kitCountOverrideReason: result.operationalKitCount < result.modelKitCount ? reason : null,
    }));
  }

  return <div className="space-y-4">
    <div className="rounded-xl border bg-white p-4">
      <Label htmlFor="settings-ask-centre">ASK centre</Label>
      <select aria-label="State or Union Territory" className="mt-2 mb-2 h-10 w-full rounded-md border bg-white px-3 text-sm" value={state} onChange={(event) => { const nextState = event.target.value; setState(nextState); setDistrictId(centres.find((item) => item.state === nextState)?.id ?? ""); }}>
        <option value="">Select State / UT</option>{allowedStates.map((item) => <option key={item} value={item}>{item}</option>)}
      </select>
      <select id="settings-ask-centre" className="h-10 w-full rounded-md border bg-white px-3 text-sm" value={centre?.id ?? ""} onChange={(event) => setDistrictId(event.target.value)} disabled={!stateCentres.length}>
        {!stateCentres.length && <option value="">No ASK listed for this State / UT</option>}{stateCentres.map((item) => <option key={item.id} value={item.id}>{item.name} · Model {item.askModel.code}{item.serviceProvider ? ` · ${item.serviceProvider.name}` : ""}</option>)}
      </select>
    </div>
    {centre && <CentreModelKitEditor key={centre.id} centre={centre} models={models} serviceProviders={serviceProviders} onSaved={onSaved} />}
  </div>;
}

function CentreModelKitEditor({ centre, models, serviceProviders, onSaved }: { centre: CentreOption; models: ModelOption[]; serviceProviders: ProviderOption[]; onSaved: (result: { modelId: string; serviceProviderId: string | null; operationalKitCount: number; modelKitCount: number }, model: ModelOption, provider: ProviderOption | null, reason: string) => void }) {
  const [modelId, setModelId] = useState(centre.askModelId);
  const [serviceProviderId, setServiceProviderId] = useState(centre.serviceProviderId ?? "");
  const [count, setCount] = useState(String(centre.operationalKitCount ?? centre.askModel.kitCount));
  const [reason, setReason] = useState(centre.kitCountOverrideReason ?? "");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const selectedModel = models.find((model) => model.id === modelId) ?? models[0];
  const selectedProvider = serviceProviders.find((provider) => provider.id === serviceProviderId) ?? null;
  const modelKitCount = selectedModel?.kitCount ?? 1;
  const minKitCount = Math.ceil(modelKitCount * 0.75);

  async function save(kitCount: number | null) {
    if (!selectedModel) { setMessage("No ASK model is available."); return; }
    if (kitCount !== null && kitCount < modelKitCount && reason.trim().length < 5) { setMessage("Enter the RO approval reference or reason (at least 5 characters)."); return; }
    setSaving(true); setMessage("");
    const response = await fetch(appUrl("/api/operations/kits"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ districtId: centre.id, modelId: selectedModel.id, serviceProviderId: serviceProviderId || null, kitCount, reason: reason.trim() }) });
    const result = await response.json().catch(() => null);
    setSaving(false);
    if (response.ok) {
      onSaved(result, selectedModel, selectedProvider, reason.trim());
      setCount(String(result.operationalKitCount));
      setMessage(`Saved ${centre.name}: Model ${selectedModel.code}, ${selectedProvider ? selectedProvider.name : "No provider"}, ${result.operationalKitCount} operational kits.`);
    } else setMessage(result?.error ?? "Could not save ASK configuration.");
  }

  return <Card className="border-violet-200 bg-violet-50/40">
    <CardHeader><CardTitle>{centre.name} · Model, service provider, and operational kits</CardTitle></CardHeader>
    <CardContent className="space-y-3">
      <p className="text-sm text-muted-foreground">Model {selectedModel?.code} baseline: {modelKitCount} kits. Operational kits may be increased above baseline. A reduction below baseline requires an RO approval reference and cannot be more than 25% below baseline.</p>
      <div className="grid gap-3 md:grid-cols-4 md:items-end">
        <div className="space-y-2"><Label htmlFor={`ask-model-${centre.id}`}>ASK model</Label><select id={`ask-model-${centre.id}`} className="h-10 w-full rounded-md border bg-white px-3 text-sm" value={modelId} onChange={(event) => { const next = models.find((model) => model.id === event.target.value); setModelId(event.target.value); if (next) setCount(String(next.kitCount)); }} disabled={saving}>{models.map((model) => <option key={model.id} value={model.id}>{model.name} · {model.kitCount} baseline kits</option>)}</select></div>
        <div className="space-y-2"><Label htmlFor={`service-provider-${centre.id}`}>Service provider</Label><select id={`service-provider-${centre.id}`} className="h-10 w-full rounded-md border bg-white px-3 text-sm" value={serviceProviderId} onChange={(event) => setServiceProviderId(event.target.value)} disabled={saving}><option value="">Unassigned</option>{serviceProviders.map((provider) => <option key={provider.id} value={provider.id}>{provider.name}</option>)}</select></div>
        <div className="space-y-2"><Label htmlFor={`operational-kit-count-${centre.id}`}>Operational kits</Label><Input id={`operational-kit-count-${centre.id}`} type="number" min={minKitCount} max={1000} value={count} onChange={(event) => setCount(event.target.value)} /></div>
        <Button type="button" disabled={saving || !selectedModel || Number(count) < minKitCount || Number(count) > 1000} onClick={() => void save(Number(count))}>{saving ? "Saving…" : "Save configuration"}</Button>
      </div>
      <div className="space-y-2"><Label htmlFor={`kit-count-reason-${centre.id}`}>RO approval reference / reason</Label><Textarea id={`kit-count-reason-${centre.id}`} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} placeholder="Required when setting operational kits below the selected model baseline." /></div>
      {Number(count) !== modelKitCount && <Button type="button" variant="outline" disabled={saving} onClick={() => { setCount(String(modelKitCount)); void save(null); }}>Restore model baseline ({modelKitCount})</Button>}
      {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
    </CardContent>
  </Card>;
}
