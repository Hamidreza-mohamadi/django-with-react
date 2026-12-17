import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderTree, Plus, Save } from "lucide-react";
import { getProductAdminOptions, createProductAdminOption } from "@/lib/shop/api";

export const Route = createFileRoute("/_authenticated/admin-category-manager")({ component: CategoryManagerPage });

type Category = { id:number; title:string; parent:number|null; slug:string; about:string; is_active:boolean; attribute_ids:number[] };
function CategoryManagerPage() {
  const qc=useQueryClient();
  const catalog=useQuery({queryKey:["product-admin-options"],queryFn:getProductAdminOptions});
  const categories=(catalog.data?.categories??[]) as Category[];
  const attributes=catalog.data?.attributes??[];
  const [selected,setSelected]=useState<number|null>(null);
  const [title,setTitle]=useState(""); const [slug,setSlug]=useState(""); const [about,setAbout]=useState("");
  const [parent,setParent]=useState<number|null>(null); const [active,setActive]=useState(true);
  const [attributeIds,setAttributeIds]=useState<number[]>([]);
  const [newTitle,setNewTitle]=useState(""); const [error,setError]=useState("");
  function loadCategory(id:number){const c=categories.find(x=>x.id===id);if(!c)return;setSelected(id);setTitle(c.title);setSlug(c.slug);setAbout(c.about);setParent(c.parent);setActive(c.is_active);setAttributeIds(c.attribute_ids??[]);setError("");}
  const save=useMutation({mutationFn:()=>createProductAdminOption({data:{kind:"update_category",category_id:selected!,title:title.trim(),slug,about,is_active:active,parent_id:parent,attribute_ids:attributeIds}}),onSuccess:async()=>{await qc.invalidateQueries({queryKey:["product-admin-options"]});setError("تغییرات دسته‌بندی ذخیره شد.");},onError:e=>setError(e instanceof Error?e.message:"ذخیره ناموفق بود.")});
  async function addCategory(){if(!newTitle.trim())return;try{const result=await createProductAdminOption({data:{kind:"category",title:newTitle.trim()}});await catalog.refetch();setNewTitle("");setSelected(Number(result.id));setError("دسته‌بندی ساخته شد؛ اطلاعاتش را تکمیل و ذخیره کن.");}catch(e){setError(e instanceof Error?e.message:"ساخت دسته‌بندی ناموفق بود.");}}
  const input="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3 text-sm";
  return <main dir="rtl" className="min-h-screen bg-muted/30"><div className="mx-auto max-w-6xl px-4 py-7">
    <header className="mb-6 flex items-center gap-3"><span className="rounded-xl bg-primary/10 p-3 text-primary"><FolderTree className="h-5 w-5"/></span><div><h1 className="text-2xl font-extrabold">مدیریت دسته‌بندی‌های محصولات</h1><p className="mt-1 text-sm text-muted-foreground">ویرایش عنوان، والد، وضعیت و ارتباط ویژگی‌ها با دسته‌بندی</p></div></header>
    {error&&<div role="status" className="mb-4 rounded-xl border p-3 text-sm">{error}</div>}
    <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
      <section className="rounded-2xl border bg-card p-4"><h2 className="mb-3 font-bold">دسته‌بندی‌ها</h2><div className="flex gap-2"><input value={newTitle} onChange={e=>setNewTitle(e.target.value)} placeholder="دسته‌بندی جدید" className="min-w-0 flex-1 rounded-lg border bg-background px-2 text-sm"/><button onClick={()=>void addCategory()} className="rounded-lg bg-primary px-3 text-primary-foreground"><Plus className="h-4 w-4"/></button></div><div className="mt-3 max-h-[65vh] space-y-1 overflow-y-auto">{categories.map(c=><button key={c.id} onClick={()=>loadCategory(c.id)} className={`w-full rounded-lg px-3 py-2 text-right text-sm ${selected===c.id?"bg-primary/10 text-primary font-semibold":"hover:bg-muted"}`}>{c.parent? "↳ ":""}{c.title}<span className="mr-2 text-xs text-muted-foreground">{c.attribute_ids?.length??0} ویژگی</span></button>)}</div></section>
      {selected===null?<section className="grid min-h-64 place-items-center rounded-2xl border bg-card p-6 text-sm text-muted-foreground">یک دسته‌بندی از فهرست انتخاب کن یا دسته جدید بساز.</section>:<section className="space-y-5 rounded-2xl border bg-card p-5">
        <div className="flex items-center justify-between"><h2 className="font-bold">ویرایش دسته‌بندی</h2><button disabled={save.isPending||!title.trim()} onClick={()=>save.mutate()} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"><Save className="h-4 w-4"/>{save.isPending?"در حال ذخیره…":"ذخیره"}</button></div>
        <div className="grid gap-4 sm:grid-cols-2"><label className="text-sm">عنوان<input className={input} value={title} onChange={e=>setTitle(e.target.value)}/></label><label className="text-sm">Slug<input className={input} dir="ltr" value={slug} onChange={e=>setSlug(e.target.value)}/></label><label className="text-sm">دسته‌بندی والد<select className={input} value={parent??""} onChange={e=>setParent(e.target.value?Number(e.target.value):null)}><option value="">بدون والد (ریشه)</option>{categories.filter(c=>c.id!==selected).map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select></label><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={active} onChange={e=>setActive(e.target.checked)} className="accent-primary"/>دسته‌بندی فعال</label></div>
        <label className="block text-sm">توضیحات<textarea rows={4} className="mt-1 w-full rounded-lg border bg-background p-3 text-sm" value={about} onChange={e=>setAbout(e.target.value)}/></label>
        <div><h3 className="mb-2 font-semibold">ویژگی‌های مرتبط با این دسته‌بندی</h3><p className="mb-3 text-xs text-muted-foreground">با تیک‌زدن، ویژگی به دسته‌بندی وصل می‌شود؛ ارتباط هر دسته مستقل است.</p><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{attributes.map(a=><label key={a.id} className="flex cursor-pointer items-center gap-2 rounded-lg border p-3 text-sm"><input type="checkbox" checked={attributeIds.includes(a.id)} onChange={e=>setAttributeIds(e.target.checked?[...attributeIds,a.id]:attributeIds.filter(id=>id!==a.id))} className="h-4 w-4 accent-primary"/>{a.title}</label>)}</div></div>
        <div className="flex justify-end"><button disabled={save.isPending||!title.trim()} onClick={()=>save.mutate()} className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"><Save className="h-4 w-4"/>ذخیره دسته‌بندی</button></div>
      </section>}
    </div>
  </div></main>;
}
