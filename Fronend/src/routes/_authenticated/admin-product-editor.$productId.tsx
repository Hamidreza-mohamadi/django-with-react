import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Image as ImageIcon, Plus, Save, Trash2 } from "lucide-react";
import { getManagedProduct, getManagedProducts, saveManagedProduct, type ManagedProductDetail, type ManagedProductVariant } from "@/lib/shop/api";

export const Route = createFileRoute("/_authenticated/admin-product-editor/$productId")({
  component: ProductEditorPage,
});

const blankVariant = (): ManagedProductVariant => ({ sku: "", price: 0, inventory: 0, is_active: true, attribute_values: [] });

function ProductEditorPage() {
  const { productId } = Route.useParams();
  const isNew = productId === "new";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const detail = useQuery({
    queryKey: ["product-admin-detail", productId],
    queryFn: () => getManagedProduct({ data: { productId: Number(productId) } }),
    enabled: !isNew && Number.isFinite(Number(productId)),
  });
  const catalog = useQuery({
    queryKey: ["product-admin-options"],
    queryFn: () => getManagedProducts({ data: { page: 1, page_size: 1 } }),
  });
  const [form, setForm] = useState<ManagedProductDetail>({
    title: "", description: "", slug: "", is_active: true, brand: null, category_ids: [], image_url: null, variants: [blankVariant()],
  });
  const [error, setError] = useState("");

  useEffect(() => {
    if (detail.data) setForm(detail.data);
  }, [detail.data]);

  const mutation = useMutation({
    mutationFn: saveManagedProduct,
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: ["product-admin"] });
      await queryClient.invalidateQueries({ queryKey: ["product-admin-detail"] });
      navigate({ to: "/admin-product-editor/$productId", params: { productId: String(saved.id) } });
    },
    onError: (reason) => setError(reason instanceof Error ? reason.message : "ذخیره محصول ناموفق بود."),
  });
  const setField = <K extends keyof ManagedProductDetail>(key: K, value: ManagedProductDetail[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  if (!isNew && detail.isLoading) return <div dir="rtl" className="p-12 text-center text-muted-foreground">در حال بارگذاری محصول…</div>;
  if (!isNew && detail.isError) return <div dir="rtl" className="p-12 text-center text-destructive">بارگذاری محصول ناموفق بود. <button onClick={() => void detail.refetch()} className="underline">تلاش دوباره</button></div>;

  return (
    <main dir="rtl" className="min-h-screen bg-muted/30">
      <div className="mx-auto max-w-5xl px-4 py-7 sm:px-6">
        <Link to="/admin-products" className="mb-5 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-primary"><ArrowRight className="h-4 w-4" /> بازگشت به محصولات</Link>
        <header className="mb-6 flex items-center justify-between gap-3">
          <div><h1 className="text-2xl font-extrabold">{isNew ? "افزودن محصول" : "ویرایش محصول"}</h1><p className="mt-1 text-sm text-muted-foreground">اطلاعات پایه، دسته‌بندی و قیمت و موجودی</p></div>
          <button onClick={() => mutation.mutate({ data: form })} disabled={mutation.isPending || !form.title.trim() || !form.variants.length} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"><Save className="h-4 w-4" />{mutation.isPending ? "در حال ذخیره…" : "ذخیره محصول"}</button>
        </header>
        {error && <div role="alert" className="mb-4 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</div>}
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
          <div className="space-y-5">
            <section className="rounded-2xl border border-border bg-card p-5">
              <h2 className="mb-4 font-bold">اطلاعات محصول</h2>
              <div className="space-y-4">
                <label className="block text-sm font-medium">نام محصول<input value={form.title} onChange={(e) => setField("title", e.target.value)} maxLength={80} required className="mt-2 h-11 w-full rounded-xl border border-input bg-background px-3 outline-none focus:ring-2 focus:ring-primary/20" placeholder="مثلاً کفش ورزشی" /></label>
                <label className="block text-sm font-medium">توضیحات<textarea value={form.description} onChange={(e) => setField("description", e.target.value)} maxLength={300} rows={4} className="mt-2 w-full resize-y rounded-xl border border-input bg-background p-3 outline-none focus:ring-2 focus:ring-primary/20" placeholder="توضیح کوتاه محصول" /></label>
                <label className="block text-sm font-medium">آدرس محصول (Slug)<input value={form.slug} onChange={(e) => setField("slug", e.target.value)} className="mt-2 h-11 w-full rounded-xl border border-input bg-background px-3 text-left outline-none focus:ring-2 focus:ring-primary/20" dir="ltr" placeholder="product-url" /></label>
              </div>
            </section>
            <section className="rounded-2xl border border-border bg-card p-5">
              <div className="mb-4 flex items-center justify-between"><h2 className="font-bold">قیمت و موجودی</h2><button type="button" onClick={() => setField("variants", [...form.variants, blankVariant()])} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-medium hover:bg-muted"><Plus className="h-4 w-4" /> افزودن تنوع</button></div>
              <div className="space-y-3">
                {form.variants.map((variant, index) => <div key={variant.id ?? index} className="grid gap-3 rounded-xl border border-border bg-muted/20 p-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
                  <label className="text-xs text-muted-foreground">SKU<input value={variant.sku} onChange={(e) => setField("variants", form.variants.map((v,i) => i===index ? {...v,sku:e.target.value} : v))} className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-2 text-sm" dir="ltr" placeholder="خودکار" /></label>
                  <label className="text-xs text-muted-foreground">قیمت (تومان)<input type="number" min={0} value={variant.price} onChange={(e) => setField("variants", form.variants.map((v,i) => i===index ? {...v,price:Number(e.target.value)} : v))} className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-2 text-sm" /></label>
                  <label className="text-xs text-muted-foreground">موجودی<input type="number" min={0} value={variant.inventory} onChange={(e) => setField("variants", form.variants.map((v,i) => i===index ? {...v,inventory:Number(e.target.value)} : v))} className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-2 text-sm" /></label>
                  <button type="button" title="حذف تنوع" aria-label="حذف تنوع" disabled={form.variants.length===1} onClick={() => setField("variants",form.variants.filter((_,i)=>i!==index))} className="self-end rounded-lg p-2 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-30"><Trash2 className="h-4 w-4" /></button>
                </div>)}
              </div>
            </section>
          </div>
          <aside className="space-y-5">
            <section className="rounded-2xl border border-border bg-card p-5">
              <h2 className="mb-4 font-bold">تصویر محصول</h2>
              {form.image_url ? <img src={form.image_url} alt={form.title} className="mb-3 aspect-square w-full rounded-xl border border-border object-cover" /> : <div className="mb-3 grid aspect-square place-items-center rounded-xl bg-muted text-muted-foreground"><ImageIcon className="h-10 w-10" /></div>}
              <p className="text-xs text-muted-foreground">نمایش تصویر فعلی؛ بارگذاری و تغییر تصویر در مرحله بعد اضافه می‌شود.</p>
            </section>
            <section className="rounded-2xl border border-border bg-card p-5">
              <h2 className="mb-4 font-bold">دسته‌بندی و برند</h2>
              <label className="mb-4 block text-sm">برند<select value={form.brand ?? ""} onChange={(e) => setField("brand", e.target.value ? Number(e.target.value) : null)} className="mt-2 h-10 w-full rounded-xl border border-input bg-background px-3"><option value="">بدون برند</option>{(catalog.data?.brands ?? []).map(b=><option key={b.id} value={b.id}>{b.title}</option>)}</select></label>
              <div className="text-sm font-medium">دسته‌بندی‌ها</div><div className="mt-2 max-h-56 space-y-2 overflow-y-auto rounded-xl border border-border p-3">
                {(catalog.data?.categories ?? []).map(c=><label key={c.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.category_ids.includes(c.id)} onChange={(e)=>setField("category_ids",e.target.checked?[...form.category_ids,c.id]:form.category_ids.filter(id=>id!==c.id))} className="accent-primary" />{c.title}</label>)}
              </div>
            </section>
            <section className="rounded-2xl border border-border bg-card p-5">
              <h2 className="mb-3 font-bold">وضعیت</h2><label className="flex items-center justify-between gap-3 text-sm"><span>{form.is_active ? "محصول فعال است" : "محصول غیرفعال است"}</span><input type="checkbox" checked={form.is_active} onChange={(e)=>setField("is_active",e.target.checked)} className="h-4 w-4 accent-primary" /></label>
            </section>
          </aside>
        </div>
        <div className="mt-6 flex justify-end"><button onClick={() => mutation.mutate(form)} disabled={mutation.isPending || !form.title.trim() || !form.variants.length} className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-50"><Save className="h-4 w-4" /> ذخیره محصول</button></div>
      </div>
    </main>
  );
}
