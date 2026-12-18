import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Image as ImageIcon, Plus, Save, Trash2, Search, Star, Eye, Heart, ShoppingBag, Tag, Upload } from "lucide-react";
import { getManagedProduct, getManagedProducts, saveManagedProduct, getProductAdminOptions, createProductAdminOption, uploadManagedProductImage, uploadManagedProductGalleryImage, deleteManagedProductGalleryImage, type ManagedProductDetail, type ManagedProductVariant } from "@/lib/shop/api";

export const Route = createFileRoute("/_authenticated/admin-product-editor/$productId")({ component: ProductEditorPage });
const blankVariant = (): ManagedProductVariant => ({ title: "", sku: "", price: 0, inventory: 0, is_active: true, attribute_values: [] });

function ProductEditorPage() {
  const { productId } = Route.useParams();
  const isNew = productId === "new";
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const imageInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const detail = useQuery({ queryKey: ["product-admin-detail", productId], queryFn: () => getManagedProduct({ data: { productId: Number(productId) } }), enabled: !isNew && Number.isFinite(Number(productId)) });
  const catalog = useQuery({ queryKey: ["product-admin-options"], queryFn: () => getProductAdminOptions() });
  const [form, setForm] = useState<ManagedProductDetail>({ title: "", description: "", slug: "", is_active: true, brand: null, category_ids: [], product_attribute_ids: [], image_url: null, gallery_images: [], variants: [blankVariant()] });
  const [error, setError] = useState("");
  const [savedMessage, setSavedMessage] = useState("");
  const [brandSearch, setBrandSearch] = useState("");
  const [categorySearch, setCategorySearch] = useState("");
  const [attributeSearch, setAttributeSearch] = useState("");
  const [newBrand, setNewBrand] = useState("");
  const [newCategory, setNewCategory] = useState("");
  const [newAttribute, setNewAttribute] = useState("");
  const [variantValueSearch, setVariantValueSearch] = useState<Record<number, string>>({});
  const [uploading, setUploading] = useState(false);
  const [galleryUploading, setGalleryUploading] = useState(false);
  useEffect(() => { if (detail.data) setForm(detail.data); }, [detail.data]);

  const mutation = useMutation({
    mutationFn: saveManagedProduct,
    onSuccess: async (saved) => {
      setForm(saved);
      setError("");
      setSavedMessage("تغییرات محصول با موفقیت ذخیره شد.");
      await queryClient.invalidateQueries({ queryKey: ["product-admin"] });
      await queryClient.invalidateQueries({ queryKey: ["product-admin-detail"] });
      if (isNew && saved.id) navigate({ to: "/admin-product-editor/$productId", params: { productId: String(saved.id) } });
    },
    onError: (reason) => setError(reason instanceof Error ? reason.message : "ذخیره محصول ناموفق بود."),
  });
  const setField = <K extends keyof ManagedProductDetail>(key: K, value: ManagedProductDetail[K]) => { setSavedMessage(""); setForm((current) => ({ ...current, [key]: value })); };
  const options = catalog.data;
  const attributes = useMemo(() => {
    const all = options?.attributes ?? [];
    const selectedIds = new Set(form.product_attribute_ids ?? []);
    return [...all.filter(a => selectedIds.has(a.id)), ...all.filter(a => !selectedIds.has(a.id))];
  }, [options, form.product_attribute_ids]);

  async function addOption(kind: "brand" | "category" | "attribute" | "attribute_value", attributeId?: number, variantIndex?: number) {
    const title = kind === "brand" ? brandSearch.trim() : kind === "category" ? categorySearch.trim() : kind === "attribute" ? attributeSearch.trim() : (variantValueSearch[attributeId ?? 0] ?? "").trim();
    if (!title) return;
    try {
      const result = await createProductAdminOption({ data: kind === "attribute_value" ? { kind, attribute_id: attributeId, value: title } : { kind, title } });
      await catalog.refetch();
      const id = Number(result.id);
      if (kind === "brand") { setField("brand", id); setBrandSearch(""); }
      if (kind === "category") { setField("category_ids", [...new Set([...form.category_ids, id])]); setCategorySearch(""); }
      if (kind === "attribute") { setField("product_attribute_ids", [...new Set([...(form.product_attribute_ids ?? []), id])]); setAttributeSearch(""); }
      if (kind === "attribute_value") {
        setField("variants", form.variants.map((v, i) => (variantIndex === undefined || i === variantIndex) ? { ...v, attribute_values: [...new Set([...v.attribute_values.filter(oldId => !(options?.attribute_values ?? []).some(av => av.attribute_id === attributeId && av.id === oldId)), id])] } : v));
        setVariantValueSearch(current => ({ ...current, [attributeId ?? 0]: "" }));
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "افزودن مورد ناموفق بود."); }
  }

  async function uploadImage(file?: File) {
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 8 * 1024 * 1024) { setError("تصویر باید معتبر و حداکثر ۸ مگابایت باشد."); return; }
    setUploading(true); setError("");
    try {
      let id = form.id;
      if (!id) id = (await saveManagedProduct({ data: form })).id;
      if (!id) throw new Error("محصول ذخیره نشد.");
      const bytes = new Uint8Array(await file.arrayBuffer());
      let binary = ""; bytes.forEach(byte => { binary += String.fromCharCode(byte); });
      const result = await uploadManagedProductImage({ data: { productId: id, fileName: file.name, mimeType: file.type, base64: btoa(binary) } });
      setField("id", id); setField("image_url", result.image_url);
      await queryClient.invalidateQueries({ queryKey: ["product-admin-detail"] });
    } catch (reason) { setError(reason instanceof Error ? reason.message : "بارگذاری تصویر ناموفق بود."); }
    finally { setUploading(false); }
  }


  async function uploadGalleryImages(fileList: FileList | null) {
    if (!fileList?.length || !form.id) return;
    const files = Array.from(fileList);
    if (files.some(file => !file.type.startsWith("image/") || file.size > 8 * 1024 * 1024)) {
      setError("همه تصاویر باید معتبر و حداکثر ۸ مگابایت باشند."); return;
    }
    setGalleryUploading(true); setError("");
    try {
      for (const file of files) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        let binary = ""; bytes.forEach(byte => { binary += String.fromCharCode(byte); });
        const saved = await uploadManagedProductGalleryImage({ data: { productId: form.id, fileName: file.name, mimeType: file.type, base64: btoa(binary) } });
        setForm(current => ({ ...current, gallery_images: [...(current.gallery_images ?? []), saved] }));
      }
      await queryClient.invalidateQueries({ queryKey: ["product-admin-detail", productId] });
    } catch (reason) { setError(reason instanceof Error ? reason.message : "بارگذاری تصاویر گالری ناموفق بود."); }
    finally { setGalleryUploading(false); }
  }

  async function removeGalleryImage(imageId: number) {
    if (!form.id || !window.confirm("این تصویر از گالری حذف شود؟")) return;
    try {
      await deleteManagedProductGalleryImage({ data: { productId: form.id, imageId } });
      setField("gallery_images", (form.gallery_images ?? []).filter(image => image.id !== imageId));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "حذف تصویر ناموفق بود."); }
  }

  if (!isNew && detail.isLoading) return <div dir="rtl" className="p-12 text-center text-muted-foreground">در حال بارگذاری محصول…</div>;
  if (!isNew && detail.isError) return <div dir="rtl" className="p-12 text-center text-destructive">بارگذاری محصول ناموفق بود. <button onClick={() => void detail.refetch()} className="underline">تلاش دوباره</button></div>;

  const inputClass = "mt-2 h-11 w-full rounded-xl border border-input bg-background px-3 outline-none focus:ring-2 focus:ring-primary/20";
  const addInput = (value: string, setValue: (v: string) => void, kind: "brand" | "category" | "attribute", label: string) => <div className="mt-3 flex gap-2"><input value={value} onChange={e => setValue(e.target.value)} placeholder={label} className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-background px-2 text-sm"/><button type="button" onClick={() => void addOption(kind)} className="rounded-lg border px-3 text-sm hover:bg-muted"><Plus className="h-4 w-4"/></button></div>;

  return <main dir="rtl" className="min-h-screen bg-muted/30"><div className="mx-auto max-w-5xl px-4 py-7 sm:px-6">
    <Link to="/admin-products" className="mb-5 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-primary"><ArrowRight className="h-4 w-4"/> بازگشت به محصولات</Link>
    <header className="mb-6 flex flex-wrap items-start justify-between gap-3"><h1 className="text-2xl font-extrabold">{isNew ? "افزودن محصول" : "ویرایش محصول"}</h1><div className="flex flex-wrap items-center gap-3">{!isNew && detail.data && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground"><span><Eye className="ml-1 inline h-3 w-3"/>بازدید: {detail.data.views_count ?? 0}</span><span><Heart className="ml-1 inline h-3 w-3"/>علاقه‌مندی: {detail.data.favorites_count ?? 0}</span><span><ShoppingBag className="ml-1 inline h-3 w-3"/>خرید: {detail.data.purchases_count ?? 0}</span><span><Star className="ml-1 inline h-3 w-3"/>میانگین امتیاز: {detail.data.average_rating ?? "—"}</span><span>تاریخ انتشار: {detail.data.created_date ? new Date(detail.data.created_date).toLocaleDateString("fa-IR") : "—"}</span></div>}<button type="button" onClick={async()=>{const previewTab=window.open("about:blank","_blank");if(!previewTab){setError("مرورگر اجازه باز کردن زبانه جدید را نداد؛ پنجره‌های بازشو را فعال کنید.");return;}previewTab.document.write("<p dir='rtl' style='font-family:sans-serif;padding:2rem'>در حال آماده‌سازی پیش‌نمایش محصول…</p>");try{const saved=await mutation.mutateAsync({data:form});previewTab.location.href=`/products/${encodeURIComponent(String(saved.id))}?previewId=${saved.id}`;}catch{previewTab.close();}}} disabled={mutation.isPending||!form.title.trim()||!form.variants.length} className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-2.5 text-sm font-semibold hover:bg-muted disabled:opacity-50"><Eye className="h-4 w-4"/>پیش‌نمایش در سایت</button></div></header>
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px]"><div className="space-y-5">
      <section className="rounded-2xl border border-border bg-card p-5"><h2 className="mb-4 font-bold">اطلاعات محصول</h2><div className="space-y-4">
        <label className="block text-sm font-medium">نام محصول<input value={form.title} onChange={e=>setField("title",e.target.value)} maxLength={80} required className={inputClass}/></label>
        <label className="block text-sm font-medium">توضیحات<textarea value={form.description} onChange={e=>setField("description",e.target.value)} maxLength={300} rows={4} className="mt-2 w-full rounded-xl border border-input bg-background p-3"/></label>
        <label className="block text-sm font-medium">Slug<input value={form.slug} onChange={e=>setField("slug",e.target.value)} className={inputClass+" text-left"} dir="ltr"/></label>
      </div></section>
      <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">ویژگی‌های محصول</h2><button type="button" disabled={!(options?.categories ?? []).some(c=>form.category_ids.includes(c.id)&&(c.attribute_ids ?? []).some(id=>!(form.product_attribute_ids ?? []).includes(id)))} onClick={()=>{const categoryAttributeIds=(options?.categories ?? []).filter(c=>form.category_ids.includes(c.id)).flatMap(c=>c.attribute_ids ?? []);setField("product_attribute_ids",[...new Set([...(form.product_attribute_ids ?? []),...categoryAttributeIds])]);}} className="rounded-lg border border-primary/30 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/5 disabled:cursor-not-allowed disabled:opacity-40">افزودن ویژگی‌های دسته‌بندی</button></div>
        <div className="flex gap-2"><input value={attributeSearch} onChange={e=>setAttributeSearch(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm" placeholder="جست‌وجو یا نام ویژگی جدید"/><button type="button" disabled={!attributeSearch.trim() || !!options?.attributes.some(a=>a.title.trim().toLocaleLowerCase()===attributeSearch.trim().toLocaleLowerCase())} onClick={()=>void addOption("attribute")} className="rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-40">+</button></div>
        <div className="mt-3 max-h-44 overflow-y-auto rounded-lg border border-border p-2">{(()=>{const filtered=attributes.filter(a=>a.title.toLocaleLowerCase().includes(attributeSearch.trim().toLocaleLowerCase()));const selected=filtered.filter(a=>(form.product_attribute_ids??[]).includes(a.id));const unselected=filtered.filter(a=>!(form.product_attribute_ids??[]).includes(a.id));const render=(items)=>items.map(a=><label key={a.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-sm"><input type="checkbox" checked={(form.product_attribute_ids??[]).includes(a.id)} onChange={e=>setField("product_attribute_ids",e.target.checked?[...new Set([...(form.product_attribute_ids??[]),a.id])]: (form.product_attribute_ids??[]).filter(id=>id!==a.id))} className="h-4 w-4 accent-primary"/><span>{a.title}</span></label>);return <>{render(selected)}{selected.length>0&&unselected.length>0&&<div className="my-2 border-t border-border/60"/>}{render(unselected)}</>;})()}</div>
        <p className="mt-2 text-xs text-muted-foreground">ویژگی‌های دسته‌بندی‌های انتخاب‌شده فقط با زدن دکمه بالا به محصول اضافه می‌شوند. پس از افزودن، می‌توانید آن‌ها را مستقل از دسته‌بندی‌ها تغییر دهید.</p>
      </section>
      <section className="rounded-2xl border border-border bg-card p-5"><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold">تنوع‌های محصول</h2><span className="mt-1 block text-xs text-muted-foreground">{form.variants.length} تنوع</span></div><button type="button" onClick={() => setField("variants", [...form.variants, blankVariant()])} className="inline-flex items-center gap-2 rounded-lg border border-primary/30 px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/5"><Plus className="h-4 w-4"/>افزودن تنوع</button></div>
        <div className="space-y-3">{form.variants.map((variant,index)=><div key={variant.id??index} className="space-y-3 rounded-xl border border-border bg-muted/20 p-3">
          <div className="grid gap-3 sm:grid-cols-[1.2fr_1fr_1fr_1fr_auto]"><label className="text-xs text-muted-foreground">عنوان تنوع<input value={variant.title ?? ""} onChange={e=>setField("variants",form.variants.map((v,i)=>i===index?{...v,title:e.target.value}:v))} maxLength={100} className="mt-1 h-10 w-full rounded-lg border bg-background px-2 text-sm"/></label><label className="text-xs text-muted-foreground">قیمت (تومان)<input type="number" min={0} value={variant.price} onChange={e=>setField("variants",form.variants.map((v,i)=>i===index?{...v,price:Number(e.target.value)}:v))} className="mt-1 h-10 w-full rounded-lg border bg-background px-2 text-sm"/></label><label className="text-xs text-muted-foreground">موجودی<input type="number" min={0} value={variant.inventory} onChange={e=>setField("variants",form.variants.map((v,i)=>i===index?{...v,inventory:Number(e.target.value)}:v))} className="mt-1 h-10 w-full rounded-lg border bg-background px-2 text-sm"/></label><label className="text-xs text-muted-foreground">SKU (اختیاری)<input value={variant.sku} onChange={e=>setField("variants",form.variants.map((v,i)=>i===index?{...v,sku:e.target.value}:v))} className="mt-1 h-10 w-full rounded-lg border bg-background px-2 text-sm" dir="ltr"/></label><button type="button" title="حذف تنوع" disabled={form.variants.length===1} onClick={()=>setField("variants",form.variants.filter((_,i)=>i!==index))} className="self-end rounded-lg p-2 text-muted-foreground hover:text-destructive disabled:opacity-30"><Trash2 className="h-4 w-4"/></button></div>
          <div className="rounded-lg p-3"><h3 className="mb-3 text-xs font-semibold">ویژگی‌های این تنوع</h3><div className="grid gap-3 sm:grid-cols-2">{(options?.attributes ?? []).filter(a=>(form.product_attribute_ids ?? []).includes(a.id)).map(a=>{const values=(options?.attribute_values ?? []).filter(av=>av.attribute_id===a.id);const selected=variant.attribute_values.find(id=>values.some(av=>av.id===id));return <div key={a.id} className="rounded-lg bg-background p-2"><label className="mb-1 block text-xs font-medium">{a.title}</label><div className="mt-2"><div className="flex gap-2"><input value={variantValueSearch[a.id] ?? ""} onChange={e=>setVariantValueSearch(current=>({...current,[a.id]:e.target.value}))} placeholder="جست‌وجو یا نام مقدار جدید" list={`variant-values-${a.id}`} className="h-8 min-w-0 flex-1 rounded-lg border border-border bg-background px-2 text-xs"/><button type="button" disabled={!(variantValueSearch[a.id] ?? "").trim() || values.some(av=>av.value.trim().toLocaleLowerCase()===(variantValueSearch[a.id] ?? "").trim().toLocaleLowerCase())} onClick={()=>void addOption("attribute_value",a.id,index)} className="rounded-lg bg-primary px-2 text-xs text-primary-foreground disabled:opacity-40" title="افزودن مقدار ویژگی">+</button></div><div className="mt-1 max-h-24 space-y-1 overflow-y-auto rounded-lg border border-border bg-background p-2"><label className={`flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-muted ${!selected?"bg-muted font-semibold":""}`}><input type="radio" name={`variant-${index}-attribute-${a.id}`} checked={!selected} onChange={()=>setField("variants",form.variants.map((v,i)=>i===index?{...v,attribute_values:v.attribute_values.filter(oldId=>!values.some(item=>item.id===oldId))}:v))} className="h-4 w-4 accent-primary"/><span>---</span></label>{[...values.filter(av=>av.id===selected),...values.filter(av=>av.id!==selected&&av.value.toLocaleLowerCase().includes((variantValueSearch[a.id] ?? "").trim().toLocaleLowerCase()))].map(av=><label key={av.id} className={`flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-muted ${selected===av.id?"bg-muted font-semibold":""}`}><input type="radio" name={`variant-${index}-attribute-${a.id}`} checked={selected===av.id} onChange={()=>setField("variants",form.variants.map((v,i)=>i===index?{...v,attribute_values:[...v.attribute_values.filter(oldId=>!values.some(item=>item.id===oldId)),av.id]}:v))} className="h-4 w-4 accent-primary"/><span>{av.value}</span></label>)}</div></div></div>})}{!(form.product_attribute_ids ?? []).length&&<p className="text-xs text-muted-foreground">ابتدا ویژگی‌ها را در بخش «ویژگی‌های محصول» انتخاب کنید.</p>}</div></div>
        </div>)}</div></section>
    </div><aside className="space-y-5">
      <section className="rounded-2xl border border-border bg-card p-5"><h2 className="mb-4 font-bold">تصویر اصلی محصول</h2>{form.image_url?<img src={form.image_url} alt={form.title} className="mb-3 aspect-square w-full rounded-xl border object-cover"/>:<div className="mb-3 grid aspect-square place-items-center rounded-xl bg-muted text-muted-foreground"><ImageIcon className="h-10 w-10"/></div>}<input ref={imageInput} type="file" accept="image/*" className="hidden" onChange={e=>void uploadImage(e.target.files?.[0])}/><button type="button" onClick={()=>imageInput.current?.click()} disabled={uploading} className="flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm hover:bg-muted"><Upload className="h-4 w-4"/>{uploading?"در حال بارگذاری…":"بارگذاری / تغییر تصویر اصلی"}</button><div className="mt-6 border-t border-border pt-4"><div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-semibold">گالری تصاویر ({form.gallery_images?.length ?? 0})</h3><button type="button" onClick={()=>galleryInput.current?.click()} disabled={galleryUploading||!form.id} className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-2 text-xs text-primary-foreground disabled:opacity-40"><Plus className="h-3.5 w-3.5"/>افزودن تصویر</button></div><input ref={galleryInput} type="file" accept="image/*" multiple className="hidden" onChange={e=>{void uploadGalleryImages(e.target.files);e.currentTarget.value="";}}/><div className="grid grid-cols-3 gap-2">{(form.gallery_images??[]).map(image=><div key={image.id} className="relative"><img src={image.url} alt={form.title} className="aspect-square w-full rounded-lg border object-cover"/><button type="button" title="حذف تصویر" onClick={()=>void removeGalleryImage(image.id)} className="absolute left-1 top-1 rounded-full bg-background/90 p-1 text-destructive shadow"><Trash2 className="h-3.5 w-3.5"/></button></div>)}</div>{galleryUploading&&<p className="mt-2 text-xs text-muted-foreground">در حال بارگذاری تصاویر…</p>}{!form.id&&<p className="mt-2 text-xs text-muted-foreground">ابتدا محصول را ذخیره کنید تا بتوانید تصاویر گالری را اضافه کنید.</p>}</div><p className="mt-2 text-xs text-muted-foreground">هر تصویر حداکثر ۸ مگابایت است. می‌توانید چند تصویر را هم‌زمان انتخاب کنید.</p></section>
      <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <h2 className="mb-3 font-semibold">برند</h2>
        <div className="flex gap-2"><input value={brandSearch} onChange={e=>setBrandSearch(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm" placeholder="جست‌وجو یا نام برند جدید"/><button type="button" disabled={!brandSearch.trim() || !!options?.brands.some(b=>b.title.trim().toLocaleLowerCase()===brandSearch.trim().toLocaleLowerCase())} onClick={()=>void addOption("brand")} className="rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-40">+</button></div>
        <div className="mt-3 max-h-44 space-y-2 overflow-y-auto rounded-lg border border-border p-3"><label className="flex cursor-pointer items-center gap-2 text-sm"><input type="radio" name="product-brand" checked={form.brand===null} onChange={()=>setField("brand",null)}/>---</label>{[...(options?.brands.filter(b=>b.id===form.brand)??[]),...(options?.brands.filter(b=>b.id!==form.brand&&b.title.toLocaleLowerCase().startsWith(brandSearch.trim().toLocaleLowerCase()))??[])].map(b=><label key={b.id} className="flex cursor-pointer items-center gap-2 text-sm"><input type="radio" name="product-brand" checked={form.brand===b.id} onChange={()=>setField("brand",b.id)}/>{b.title}</label>)}</div>
      </section>
      <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <h2 className="mb-3 font-semibold">دسته‌بندی‌ها</h2>
        <div className="flex gap-2"><input value={categorySearch} onChange={e=>setCategorySearch(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm" placeholder="جست‌وجو یا نام دسته‌بندی جدید"/><button type="button" disabled={!categorySearch.trim() || !!options?.categories.some(c=>c.title.trim().toLocaleLowerCase()===categorySearch.trim().toLocaleLowerCase())} onClick={()=>void addOption("category")} className="rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground disabled:opacity-40">+</button></div>
        <div className="mt-3 max-h-44 space-y-2 overflow-y-auto rounded-lg border border-border p-3">{(()=>{const filtered=options?.categories.filter(c=>c.title.toLocaleLowerCase().includes(categorySearch.trim().toLocaleLowerCase()))??[];const selected=filtered.filter(c=>form.category_ids.includes(c.id));const unselected=filtered.filter(c=>!form.category_ids.includes(c.id));const render=(items)=>items.map(c=><label key={c.id} className="flex cursor-pointer items-center gap-2 text-sm"><input type="checkbox" checked={form.category_ids.includes(c.id)} onChange={e=>{if(e.target.checked){const byId=new Map((options?.categories??[]).map(item=>[item.id,item]));const withParents=new Set(form.category_ids);let current=byId.get(c.id);while(current){withParents.add(current.id);current=current.parent==null?undefined:byId.get(current.parent);}setField("category_ids",[...withParents]);}else{setField("category_ids",form.category_ids.filter(id=>id!==c.id));}}}/>{c.title}</label>);return <>{render(selected)}{selected.length>0&&unselected.length>0&&<div className="my-2 border-t border-border/60"/>}{render(unselected)}</>})()}</div>
      </section>
      <section className="rounded-2xl border border-border bg-card p-5"><h2 className="mb-3 font-bold">وضعیت</h2><label className="flex items-center justify-between text-sm"><span>{form.is_active?"محصول فعال است":"محصول غیرفعال است"}</span><input type="checkbox" checked={form.is_active} onChange={e=>setField("is_active",e.target.checked)} className="h-4 w-4 accent-primary"/></label></section>
    </aside></div><div className="mt-6 space-y-3">{error && <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</div>}{savedMessage && <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm text-emerald-700 dark:text-emerald-400">{savedMessage}</div>}<div className="flex justify-end"><button onClick={() => { setError(""); setSavedMessage(""); mutation.mutate({data:form}); }} disabled={mutation.isPending||!form.title.trim()||!form.variants.length} className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-50"><Save className="h-4 w-4"/>{mutation.isPending?"در حال ذخیره…":"ذخیره محصول"}</button></div></div>
  </div></main>;
}
