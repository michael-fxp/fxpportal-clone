/** Shared image upload field. Files stay local; onChange receives the current File[]. */
function createUploadDropzone({id,label,accept='image/jpeg,image/png,image/webp',maxFiles=1,maxBytes=10*1024*1024,help='',prompt='',errorId=id+'-error',chooseId=id+'-choose',onChange=()=>{}}){
 const element=document.createElement('div');element.className='upload-component';
 const labelNode=document.createElement('label');labelNode.className='upload-label';labelNode.htmlFor=id;labelNode.textContent=label;
 const input=document.createElement('input');input.type='file';input.id=id;input.name=id;input.accept=accept;input.multiple=maxFiles>1;input.className='sr-only';input.tabIndex=-1;input.setAttribute('aria-describedby',id+'-help '+errorId);
 const zone=document.createElement('div');zone.className='upload-zone fxp-dropzone';
 const empty=document.createElement('div');
 empty.innerHTML='<svg class="upload-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><path d="M12 16V3m-5 5 5-5 5 5M4 15v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5"/></svg>';
 const instruction=document.createElement('p');instruction.textContent=prompt||(maxFiles>1?'Drag your photos here, or choose files':'Drag your image here, or choose a file');
 const hint=document.createElement('p');hint.id=id+'-help';hint.className='fine';hint.textContent=help||'JPG, PNG or WebP · Up to 10 MB';
 const choose=document.createElement('button');choose.type='button';choose.id=chooseId;choose.className='btn btn-outline btn-sm';choose.textContent=maxFiles>1?'Choose files':'Choose file';choose.setAttribute('aria-label',(maxFiles>1?'Choose files for ':'Choose file for ')+label.replace(/\s*\*$/,''));
 const list=document.createElement('div');list.className='dropzone-files';list.setAttribute('aria-live','polite');
 const error=document.createElement('p');error.id=errorId;error.className='field-error';error.setAttribute('role','alert');error.hidden=true;
 empty.append(instruction,hint);zone.append(empty,list,choose);element.append(labelNode,input,zone,error);
 let files=[],urls=[];
 const sizeText=bytes=>bytes<1024*1024?Math.max(1,Math.round(bytes/1024))+' KB':(bytes/1024/1024).toFixed(1)+' MB';
 function setError(message=''){error.textContent=message;error.hidden=!message;input.setAttribute('aria-invalid',String(!!message));choose.setAttribute('aria-invalid',String(!!message));choose.setAttribute('aria-describedby',id+'-help '+errorId);zone.classList.toggle('is-error',!!message)}
 function render(){
  urls.forEach(url=>URL.revokeObjectURL(url));urls=[];list.replaceChildren();empty.hidden=files.length>0;
  // Keep format guidance available when files are selected.
  if(files.length){zone.prepend(hint)}else{empty.append(hint)}
  files.forEach((file,index)=>{
   const row=document.createElement('div');row.className='file-result';
   const image=document.createElement('img');image.alt=label.replace(/\s*\*$/,'')+': '+file.name;image.src=URL.createObjectURL(file);urls.push(image.src);
   const details=document.createElement('div');details.className='file-details';
   const name=document.createElement('div');name.className='file-name';name.textContent=file.name;
   const size=document.createElement('div');size.className='file-size';size.textContent=sizeText(file.size);details.append(name,size);
   const remove=document.createElement('button');remove.type='button';remove.className='btn btn-icon';remove.textContent='×';remove.setAttribute('aria-label','Remove '+file.name);
   remove.addEventListener('click',()=>{setFiles(files.filter((_,i)=>i!==index),{notify:true});choose.focus()});
   row.append(image,details,remove);list.append(row);
  });
  choose.textContent=files.length?(maxFiles>1?'Add photos':'Replace file'):(maxFiles>1?'Choose files':'Choose file');
 }
 function setFiles(next,{notify=false,append=false}={}){
  const incoming=Array.from(next);const candidate=append&&maxFiles>1?[...files,...incoming]:incoming;
  if(candidate.length>maxFiles){setError(maxFiles===1?'Choose one image at a time.':`Choose up to ${maxFiles} photos.`);return false}
  if(candidate.some(file=>!accept.split(',').includes(file.type)||!file.size||! /\.(jpe?g|png|webp)$/i.test(file.name))){setError('Choose a valid JPG, PNG or WebP image.');return false}
  if(candidate.some(file=>file.size>maxBytes)){setError(`Choose images up to ${Math.round(maxBytes/1024/1024)} MB each.`);return false}
  setError();input.value='';
  if(candidate.length!==files.length||candidate.some((file,i)=>file!==files[i])){files=candidate;render()}
  if(notify)onChange([...files]);return true;
 }
 choose.addEventListener('click',()=>input.click());
 input.addEventListener('change',event=>{event.stopPropagation();if(input.files.length)setFiles(input.files,{notify:true,append:true});input.value=''});
 let dragDepth=0;
 zone.addEventListener('dragenter',event=>{event.preventDefault();dragDepth++;zone.classList.add('is-dragover')});
 zone.addEventListener('dragover',event=>{event.preventDefault();if(event.dataTransfer)event.dataTransfer.dropEffect='copy'});
 zone.addEventListener('dragleave',event=>{event.preventDefault();if(--dragDepth<=0){dragDepth=0;zone.classList.remove('is-dragover')}});
 zone.addEventListener('drop',event=>{event.preventDefault();dragDepth=0;zone.classList.remove('is-dragover');if(event.dataTransfer?.files.length)setFiles(event.dataTransfer.files,{notify:true,append:true})});
 window.addEventListener('pagehide',()=>{urls.forEach(url=>URL.revokeObjectURL(url));urls=[]});
 return {element,input,setFiles,setError,focus:()=>choose.focus(),get files(){return [...files]}};
}
