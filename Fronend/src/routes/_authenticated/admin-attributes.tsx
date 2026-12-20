import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { SlidersHorizontal, Plus, Save, Trash2, Tag } from "lucide-react";
import {
  getCategoryManagerOptions,
  createProductAdminOption,
  deleteProductAdminAttribute,
  deleteProductAdminAttributeValue,
} from "@/lib/shop/api";

export const Route = createFileRoute("/_authenticated/admin-attributes")({
  component: AdminAttributesPage,
});

type Attribute = { id: number; title: string };
type AttributeValue = { id: number; attribute_id: number; attribute__title: string; value: string };

function AdminAttributesPage() {
  const qc = useQueryClient();
  const catalog = useQuery({ queryKey: ["product-admin-options"], queryFn: getCategoryManagerOptions });
  const attributes = (catalog.data?.attributes ?? []) as Attribute[];
  const values = (catalog.data?.attribute_values ?? []) as AttributeValue[];
  const [selectedAttributeId, setSelectedAttributeId] = useState<number | null>(null);
  const [selectedValueId, setSelectedValueId] = useState<number | null>(null);
  const [newAttributeTitle, setNewAttributeTitle] = useState("");
  const [newValue, setNewValue] = useState("");
  const [attributeTitle, setAttributeTitle] = useState("");
  const [valueText, setValueText] = useState("");
  const [attributeSearch, setAttributeSearch] = useState("");
  const [valueSearch, setValueSearch] = useState("");
  const [confirmAttributeDelete, setConfirmAttributeDelete] = useState(false);
  const [confirmValueDelete, setConfirmValueDelete] = useState(false);
  const [message, setMessage] = useState("");

  const selectedAttribute = attributes.find((item) => item.id === selectedAttributeId) ?? null;
  const attributeValues = values.filter((item) => item.attribute_id === selectedAttributeId);
  const selectedValue = attributeValues.find((item) => item.id === selectedValueId) ?? null;
  const input = "mt-1 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm";

  async function addAttribute() {
    const title = newAttributeTitle.trim();
    if (!title) return;
    try {
      const result = await createProductAdminOption({ data: { kind: "attribute", title } });
      await qc.invalidateQueries({ queryKey: ["product-admin-options"] });
      setNewAttributeTitle("");
      setSelectedAttributeId(Number(result.id));
      setSelectedValueId(null);
      setAttributeTitle(String(result.title ?? title));
      setMessage("ویژگی ایجاد شد.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "ساخت ویژگی ناموفق بود.");
    }
  }

  async function addValue() {
    const value = newValue.trim();
    if (!selectedAttributeId || !value) return;
    try {
      const result = await createProductAdminOption({
        data: { kind: "attribute_value", attribute_id: selectedAttributeId, value },
      });
      await qc.invalidateQueries({ queryKey: ["product-admin-options"] });
      setNewValue("");
      setSelectedValueId(Number(result.id));
      setValueText(String(result.value ?? value));
      setMessage("مقدار ویژگی اضافه شد.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "افزودن مقدار ناموفق بود.");
    }
  }

  function loadAttribute(id: number) {
    const item = attributes.find((attribute) => attribute.id === id);
    if (!item) return;
    setSelectedAttributeId(id);
    setSelectedValueId(null);
    setAttributeTitle(item.title);
    setNewValue("");
    setConfirmAttributeDelete(false);
    setMessage("");
  }

  function loadValue(id: number) {
    const item = attributeValues.find((value) => value.id === id);
    if (!item) return;
    setSelectedValueId(id);
    setValueText(item.value);
    setConfirmValueDelete(false);
    setMessage("");
  }

  const saveAttribute = useMutation({
    mutationFn: () => createProductAdminOption({
      data: { kind: "update_attribute", attribute_id: selectedAttributeId!, title: attributeTitle.trim() },
    }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["product-admin-options"] });
      setMessage("ویژگی ذخیره شد.");
    },
    onError: (error) => setMessage(error instanceof Error ? error.message : "ذخیره ویژگی ناموفق بود."),
  });

  const saveValue = useMutation({
    mutationFn: () => createProductAdminOption({
      data: { kind: "update_attribute_value", attribute_value_id: selectedValueId!, value: valueText.trim() },
    }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["product-admin-options"] });
      setMessage("مقدار ویژگی ذخیره شد.");
    },
    onError: (error) => setMessage(error instanceof Error ? error.message : "ذخیره مقدار ناموفق بود."),
  });

  const removeAttribute = useMutation({
    mutationFn: () => deleteProductAdminAttribute({ data: { attributeId: selectedAttributeId! } }),
    onSuccess: async () => {
      setSelectedAttributeId(null);
      setSelectedValueId(null);
      setConfirmAttributeDelete(false);
      await qc.invalidateQueries({ queryKey: ["product-admin-options"] });
      setMessage("ویژگی حذف شد.");
    },
    onError: (error) => setMessage(error instanceof Error ? error.message : "حذف ویژگی ناموفق بود."),
  });

  const removeValue = useMutation({
    mutationFn: () => deleteProductAdminAttributeValue({ data: { valueId: selectedValueId! } }),
    onSuccess: async () => {
      setSelectedValueId(null);
      setConfirmValueDelete(false);
      await qc.invalidateQueries({ queryKey: ["product-admin-options"] });
      setMessage("مقدار ویژگی حذف شد.");
    },
    onError: (error) => setMessage(error instanceof Error ? error.message : "حذف مقدار ناموفق بود."),
  });

  const filteredAttributes = attributes.filter((item) =>
    item.title.toLocaleLowerCase().includes(attributeSearch.trim().toLocaleLowerCase()),
  );
  const filteredValues = attributeValues.filter((item) =>
    item.value.toLocaleLowerCase().includes(valueSearch.trim().toLocaleLowerCase()),
  );

  return (
    <main dir="rtl" className="min-h-screen bg-muted/30">
      <div className="mx-auto max-w-6xl px-4 py-7">
        <header className="mb-6 flex items-center gap-3">
          <span className="rounded-xl bg-primary/10 p-3 text-primary"><SlidersHorizontal className="h-5 w-5" /></span>
          <div>
            <h1 className="text-2xl font-extrabold">مدیریت ویژگی‌ها و مقادیر</h1>
            <p className="mt-1 text-sm text-muted-foreground">تعریف ویژگی‌های محصولات و مدیریت مقدارهای قابل انتخاب برای هر ویژگی</p>
          </div>
        </header>

        {message && <div role="status" className="mb-4 rounded-xl border p-3 text-sm">{message}</div>}

        <div className="grid gap-5 lg:grid-cols-[210px_minmax(0,1fr)_230px]">
          <section className="rounded-2xl border bg-card p-4">
            <h2 className="mb-3 flex items-center gap-2 font-bold"><Tag className="h-4 w-4" />ویژگی‌ها</h2>
            <div className="flex gap-2">
              <input value={newAttributeTitle} onChange={(event) => setNewAttributeTitle(event.target.value)} placeholder="ویژگی جدید" className="min-w-0 flex-1 rounded-lg border bg-background px-2 text-sm" />
              <button type="button" onClick={() => void addAttribute()} disabled={!newAttributeTitle.trim()} className="rounded-lg bg-primary px-3 text-primary-foreground disabled:opacity-50"><Plus className="h-4 w-4" /></button>
            </div>
            <input value={attributeSearch} onChange={(event) => setAttributeSearch(event.target.value)} placeholder="جست‌وجوی ویژگی…" className="mt-3 h-9 w-full rounded-lg border bg-background px-3 text-sm" />
            <div className="mt-3 max-h-[65vh] space-y-1 overflow-y-auto">
              {filteredAttributes.map((item) => (
                <button key={item.id} type="button" onClick={() => loadAttribute(item.id)} className={`w-full rounded-lg px-3 py-2 text-right text-sm ${selectedAttributeId === item.id ? "bg-primary/10 font-semibold text-primary" : "hover:bg-muted"}`}>
                  {item.title}<span className="mr-2 text-xs text-muted-foreground">{values.filter((value) => value.attribute_id === item.id).length} مقدار</span>
                </button>
              ))}
              {filteredAttributes.length === 0 && <p className="px-2 py-3 text-xs text-muted-foreground">ویژگی‌ای پیدا نشد.</p>}
            </div>
          </section>

          <section className="min-h-64 space-y-5 rounded-2xl border bg-card p-5">
            {selectedAttribute ? (
              <>
                <div>
                  <h2 className="font-bold">ویرایش ویژگی</h2>
                  <label className="mt-3 block text-sm">نام ویژگی<input className={input} value={attributeTitle} onChange={(event) => setAttributeTitle(event.target.value)} /></label>
                </div>
                <div className="flex items-center justify-between border-t pt-4">
                  <button type="button" onClick={() => setConfirmAttributeDelete(true)} className="inline-flex items-center gap-2 rounded-xl border border-destructive/40 px-3 py-2 text-sm text-destructive hover:bg-destructive/5"><Trash2 className="h-4 w-4" />حذف ویژگی</button>
                  <button type="button" disabled={saveAttribute.isPending || !attributeTitle.trim()} onClick={() => saveAttribute.mutate()} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"><Save className="h-4 w-4" />{saveAttribute.isPending ? "در حال ذخیره…" : "ذخیره ویژگی"}</button>
                </div>
                {confirmAttributeDelete && <div role="alertdialog" className="rounded-xl border border-destructive/30 bg-destructive/5 p-4"><p className="mb-3 text-sm">حذف ویژگی «{attributeTitle}» قطعی شود؟ اگر در دسته‌بندی یا محصولی استفاده شده باشد، حذف انجام نمی‌شود.</p><div className="flex gap-2"><button type="button" disabled={removeAttribute.isPending} onClick={() => removeAttribute.mutate()} className="rounded-lg bg-destructive px-4 py-2 text-sm text-white">{removeAttribute.isPending ? "در حال حذف…" : "اوکی، حذف کن"}</button><button type="button" onClick={() => setConfirmAttributeDelete(false)} className="rounded-lg border px-4 py-2 text-sm">کنسل</button></div></div>}
                <div className="border-t pt-4">
                  <h3 className="mb-3 font-bold">مقدارهای ویژگی</h3>
                  <p className="mb-3 text-sm text-muted-foreground">{selectedAttribute.title}</p>
                  <div className="flex gap-2">
                    <input value={newValue} onChange={(event) => setNewValue(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") void addValue(); }} placeholder="مقدار جدید" className="min-w-0 flex-1 rounded-lg border bg-background px-2 text-sm" />
                    <button type="button" onClick={() => void addValue()} disabled={!newValue.trim()} className="rounded-lg bg-primary px-3 text-primary-foreground disabled:opacity-50"><Plus className="h-4 w-4" /></button>
                  </div>
                  <input value={valueSearch} onChange={(event) => setValueSearch(event.target.value)} placeholder="جست‌وجوی مقدار…" className="mt-3 h-9 w-full rounded-lg border bg-background px-3 text-sm" />
                  <div className="mt-3 max-h-[35vh] space-y-1 overflow-y-auto">
                    {filteredValues.map((item) => (
                      <button key={item.id} type="button" onClick={() => loadValue(item.id)} className={`w-full rounded-lg px-3 py-2 text-right text-sm ${selectedValueId === item.id ? "bg-primary/10 font-semibold text-primary" : "hover:bg-muted"}`}>{item.value}</button>
                    ))}
                    {filteredValues.length === 0 && <p className="px-2 py-3 text-xs text-muted-foreground">مقداری برای این ویژگی ثبت نشده است.</p>}
                  </div>
                </div>
              </>
            ) : <div className="grid min-h-56 place-items-center text-center text-sm text-muted-foreground">یک ویژگی از فهرست انتخاب کن یا ویژگی جدید بساز.</div>}
          </section>

          <section className="rounded-2xl border bg-card p-4">
            <h2 className="mb-3 font-bold">ویرایش مقدار ویژگی</h2>
            {selectedAttribute && selectedValue ? (
              <>
                <p className="mb-3 text-sm text-muted-foreground">ویژگی مربوط: {selectedAttribute.title}</p>
                <label className="block text-sm">مقدار<input className={input} value={valueText} onChange={(event) => setValueText(event.target.value)} /></label>
                <div className="mt-4 flex items-center justify-between border-t pt-4">
                  <button type="button" onClick={() => setConfirmValueDelete(true)} className="inline-flex items-center gap-2 rounded-xl border border-destructive/40 px-3 py-2 text-sm text-destructive hover:bg-destructive/5"><Trash2 className="h-4 w-4" />حذف مقدار</button>
                  <button type="button" disabled={saveValue.isPending || !valueText.trim()} onClick={() => saveValue.mutate()} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"><Save className="h-4 w-4" />{saveValue.isPending ? "در حال ذخیره…" : "ذخیره"}</button>
                </div>
                {confirmValueDelete && <div role="alertdialog" className="mt-4 rounded-xl border border-destructive/30 bg-destructive/5 p-4"><p className="mb-3 text-sm">حذف مقدار «{valueText}» قطعی شود؟ اگر در تنوع محصولی استفاده شده باشد، حذف انجام نمی‌شود.</p><div className="flex gap-2"><button type="button" disabled={removeValue.isPending} onClick={() => removeValue.mutate()} className="rounded-lg bg-destructive px-4 py-2 text-sm text-white">{removeValue.isPending ? "در حال حذف…" : "اوکی، حذف کن"}</button><button type="button" onClick={() => setConfirmValueDelete(false)} className="rounded-lg border px-4 py-2 text-sm">کنسل</button></div></div>}
              </>
            ) : <div className="grid min-h-48 place-items-center text-center text-sm text-muted-foreground">از فهرست مقدارهای وسط صفحه، یک مقدار را برای ویرایش انتخاب کن.</div>}
          </section>
        </div>
      </div>
    </main>
  );
}
