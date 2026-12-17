"use client";
import {useEffect,useRef,useState} from "react";
import {usePathname} from "next/navigation";
import {ImagePlus,Trash2,ArrowUpRight,LoaderCircle,ShieldCheck} from "lucide-react";
import {browserFamily,pageContext,severities,sensitive,imageTypes,maxBytes,type Severity} from "@/lib/support/types";
import {explain,supportRequest} from "./api";

export function Report({active,onSent}:{active:boolean;onSent:(n:number)=>void}) {
  const [title,setTitle]=useState(""), [description,setDescription]=useState("");
  const [severity,setSeverity]=useState<Severity>("annoying");
  const [file,setFile]=useState<File>(),[preview,setPreview]=useState("");
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[over,setOver]=useState(false);
  const nonce=useRef(""),lock=useRef(false);
  const pathname=usePathname();
  useEffect(()=>{
    if(!file){setPreview("");return}
    const url=URL.createObjectURL(file);setPreview(url);return ()=>URL.revokeObjectURL(url);
  },[file]);
  function attach(item?:File) {
    if(!item||lock.current)return;
    if(!imageTypes.includes(item.type)||!item.size||item.size>maxBytes){
      setError("Choisissez une image PNG, JPEG ou WebP de 3 Mo maximum.");return
    }
    nonce.current="";setError("");setFile(item);
  }
  useEffect(()=>{
    if(!active)return;
    function paste(e:ClipboardEvent){
      const item=e.clipboardData?.files[0];
      if(item){e.preventDefault();attach(item)}
    }
    document.addEventListener("paste",paste);
    return ()=>document.removeEventListener("paste",paste);
  },[active]);
  async function submit(e:React.FormEvent){
    e.preventDefault();
    if(lock.current)return;
    if(!title.trim()||!description.trim()){setError("Complétez le titre et la description.");return}
    if(sensitive(title+" "+description)){setError("Retirez les identifiants secrets et les liens privés avant l’envoi.");return}
    lock.current=true;setBusy(true);setError("");nonce.current ||= crypto.randomUUID();
    try{
      const data={action:"create",nonce:nonce.current,title,description,severity,page:pageContext(pathname),
        browser:browserFamily(navigator.userAgent),viewport:window.screen.width+" × "+window.screen.height};
      const response=await supportRequest<{number:number}>("",data,file);
      setTitle("");setDescription("");setFile(undefined);setSeverity("annoying");nonce.current="";
      onSent(response.number);
    }catch(err){setError(explain(err))}
    finally{lock.current=false;setBusy(false)}
  }
  return <form className="ca-form" onSubmit={submit} onChange={()=>{nonce.current=""}} hidden={!active}>
    <fieldset disabled={busy}>
      <label>Titre<input maxLength={150} required placeholder="Qu’est-ce qui ne va pas ?" value={title} onChange={e=>setTitle(e.target.value)}/></label>
      <label>Description<textarea rows={4} maxLength={6000} required placeholder="Que s’est-il passé ? Qu’attendiez-vous ?" value={description} onChange={e=>setDescription(e.target.value)}/></label>
      <div><p className="ca-field-name" id="ca-severity">Gravité</p>
        <div className="ca-severity" role="group" aria-labelledby="ca-severity">
          {(Object.keys(severities) as Severity[]).map(k=><button type="button" key={k} aria-pressed={severity===k} data-level={k} onClick={()=>{nonce.current="";setSeverity(k)}}><i/>{severities[k]}</button>)}
        </div>
      </div>
      <div><p className="ca-field-name">Capture d’écran <span>Facultative</span></p>
        {file&&preview?<div className="ca-preview"><img src={preview} alt="Aperçu de la capture"/><button type="button" onClick={()=>{setFile(undefined);nonce.current=""}}><Trash2 size={16}/> Supprimer</button></div>:
        <label className="ca-drop" data-over={over} onDragOver={e=>{e.preventDefault();setOver(true)}} onDragLeave={()=>setOver(false)}
          onDrop={e=>{e.preventDefault();setOver(false);attach(e.dataTransfer.files[0])}}>
          <ImagePlus size={23}/><b>Choisir une image</b><span>Déposez ou collez votre capture ici</span>
          <small>PNG, JPEG ou WebP · 3 Mo maximum</small>
          <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Choisir une capture" onChange={e=>{attach(e.target.files?.[0]);e.target.value=""}}/>
        </label>}
      </div>
      <div className="ca-hint"><ShieldCheck size={16}/><span>Masquez les informations confidentielles. La rubrique, l’espace, l’auteur, le navigateur et la taille de l’écran seront ajoutés.</span></div>
      {error&&<p role="alert" className="ca-error">{error}</p>}
      <button className="ca-primary" type="submit">{busy?<><LoaderCircle className="animate-spin" size={17}/>Envoi en cours…</>:<>Envoyer le signalement <ArrowUpRight size={17}/></>}</button>
    </fieldset>
  </form>
}

