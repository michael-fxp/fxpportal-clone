/**
 * Radio or checkbox dropdown with native option controls and removable selections.
 * onChange receives a string (single) or a fresh string array (multiple).
 * The parent owns form serialization; option names only group local radios.
 * API: element, value, values, setValue(value, {notify}), setDisabledValues(values),
 * setError(message), focus(), close(), destroy(). IDs must be unique per instance.
 * Option inputs carry data-selection-option for parent serialization/validation.
 */
function createSelectionDropdown({id,name=id,label,options=[],multiple=false,maxSelections=3,required=false,help='',placeholder=multiple?'Select options':'Select an option',onChange}){
 const items=options.map(option=>typeof option==='string'?{value:option,label:option}:{...option,value:String(option.value)});
 const limit=Math.max(1,Number(maxSelections)||3);
 let selected=[],disabledValues=new Set(),opened=false;
 const element=document.createElement('div');element.className='fxp-selection';
 const title=document.createElement('label');title.className='fxp-selection__label';title.id=id+'-label';title.htmlFor=id;title.textContent=label+(required?' *':'');
 const control=document.createElement('div');control.className='fxp-selection__control';
 const trigger=document.createElement('button');trigger.type='button';trigger.id=id;trigger.className='fxp-selection__trigger';trigger.setAttribute('aria-expanded','false');trigger.setAttribute('aria-controls',id+'-menu');trigger.setAttribute('aria-labelledby',title.id+' '+id+'-summary');
 const summary=document.createElement('span');summary.id=id+'-summary';summary.className='fxp-selection__summary';
 const arrow=document.createElementNS('http://www.w3.org/2000/svg','svg');arrow.setAttribute('class','fxp-selection__arrow');arrow.setAttribute('viewBox','0 0 20 20');arrow.setAttribute('fill','none');arrow.setAttribute('aria-hidden','true');
 const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d','m6 8 4 4 4-4');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','1.7');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');arrow.append(path);trigger.append(summary,arrow);
 const chips=document.createElement('div');chips.className='fxp-selection__chips';
 const hint=document.createElement('div');hint.id=id+'-help';hint.className='fxp-selection__help';
 const error=document.createElement('div');error.id=id+'-error';error.className='fxp-selection__error';error.setAttribute('aria-live','polite');error.hidden=true;
 trigger.setAttribute('aria-describedby',hint.id+' '+error.id);
 const menu=document.createElement('div');menu.id=id+'-menu';menu.className='fxp-selection__menu';menu.setAttribute('role','group');menu.setAttribute('aria-labelledby',title.id);menu.hidden=true;
 const status=document.createElement('div');status.className='fxp-selection__status';status.setAttribute('aria-live','polite');menu.append(status);
 const rows=items.map((item,index)=>{
  let row,input;
  if(multiple&&typeof createCheckbox==='function'){
   row=createCheckbox({name:'',id:id+'-option-'+index,label:item.label,compact:true});input=row.querySelector('input');
  }else{
   row=document.createElement('label');input=document.createElement('input');input.type=multiple?'checkbox':'radio';input.id=id+'-option-'+index;const text=document.createElement('span');text.textContent=item.label;row.append(input,text);
  }
  row.classList.add('fxp-selection__option');input.dataset.selectionOption='true';input.name=multiple?'':id+'-options';input.value=item.value;
  input.addEventListener('change',()=>{
   if(multiple){
    const next=input.checked?[...selected,item.value]:selected.filter(value=>value!==item.value);
    update(next,true);
   }else{update([item.value],true);close();trigger.focus();}
  });menu.append(row);return {item,row,input};
 });
 control.append(trigger,chips);element.append(title,control,hint,error,menu);
 function notify(){if(onChange)onChange(multiple?[...selected]:(selected[0]||''));}
 function update(values,emit=false){
  const incoming=Array.isArray(values)?values:(values?[values]:[]);
  const next=[...new Set(incoming.map(String))].filter(value=>items.some(item=>item.value===value)).slice(0,multiple?limit:1);
  const changed=next.join('\u0000')!==selected.join('\u0000');selected=next;
  summary.textContent=multiple?(selected.length?'':placeholder):(items.find(item=>item.value===selected[0])?.label||placeholder);
  if(multiple&&selected.length)summary.textContent=selected.map(value=>items.find(item=>item.value===value).label).join(', ');
  summary.classList.toggle('fxp-selection__summary--hidden',multiple&&selected.length>0);
  chips.replaceChildren();chips.hidden=!multiple||!selected.length;
  for(const value of multiple?selected:[]){
   const chip=document.createElement('span');chip.className='fxp-selection__chip';const text=document.createElement('span');text.textContent=items.find(item=>item.value===value).label;
   const remove=document.createElement('button');remove.type='button';remove.className='fxp-selection__remove';remove.setAttribute('aria-label','Remove '+text.textContent);
   const closeIcon=document.createElementNS('http://www.w3.org/2000/svg','svg');closeIcon.setAttribute('viewBox','0 0 16 16');closeIcon.setAttribute('width','12');closeIcon.setAttribute('height','12');closeIcon.setAttribute('fill','none');closeIcon.setAttribute('aria-hidden','true');closeIcon.setAttribute('focusable','false');
   const closePath=document.createElementNS('http://www.w3.org/2000/svg','path');closePath.setAttribute('d','m4 4 8 8M12 4l-8 8');closePath.setAttribute('stroke','currentColor');closePath.setAttribute('stroke-width','1.75');closePath.setAttribute('stroke-linecap','round');closeIcon.append(closePath);remove.append(closeIcon);
   remove.addEventListener('click',()=>{update(selected.filter(item=>item!==value),true);trigger.focus();});chip.append(text,remove);chips.append(chip);
  }
  for(const {item,row,input} of rows){input.checked=selected.includes(item.value);input.disabled=!!item.disabled||disabledValues.has(item.value)||(multiple&&selected.length>=limit&&!input.checked);row.classList.toggle('is-selected',input.checked);}
  hint.textContent=help||(multiple?'Choose up to '+limit+' options.':'');hint.hidden=!hint.textContent;
  status.textContent=multiple?selected.length+' of '+limit+' selected'+(selected.length>=limit?' · Remove one to choose another.':''):'Choose one option';
  if(opened)position();if(emit&&changed)notify();
 }
 function position(){
  const rect=control.getBoundingClientRect(),gap=6,edge=12;
  const viewportWidth=document.documentElement.clientWidth,viewportHeight=window.innerHeight;
  const below=viewportHeight-rect.bottom-gap-edge,above=rect.top-gap-edge;
  const flip=below<220&&above>below;
  const height=Math.max(0,Math.min(280,flip?above:below));
  menu.style.width=Math.min(rect.width,viewportWidth-edge*2)+'px';menu.style.left=Math.max(edge,Math.min(rect.left,viewportWidth-rect.width-edge))+'px';menu.style.maxHeight=height+'px';
  menu.style.top=flip?'auto':Math.max(edge,rect.bottom+gap)+'px';menu.style.bottom=flip?Math.max(edge,viewportHeight-rect.top+gap)+'px':'auto';
 }
 function outside(event){if(!element.contains(event.target))close();}
 function keyboard(event){if(event.key==='Escape'){event.preventDefault();close();trigger.focus();}}
 function focusOutside(event){if(!element.contains(event.target))close();}
 function open(focusOption=false){
  if(!opened){opened=true;menu.hidden=false;trigger.setAttribute('aria-expanded','true');position();document.addEventListener('pointerdown',outside);document.addEventListener('keydown',keyboard);document.addEventListener('focusin',focusOutside);window.addEventListener('resize',position);window.addEventListener('scroll',position,true);}
  if(focusOption){const target=rows.find(row=>row.input.checked&&!row.input.disabled)||rows.find(row=>!row.input.disabled);if(target){target.input.focus({preventScroll:true});menu.scrollTop=Math.max(0,target.row.offsetTop-(menu.clientHeight-target.row.offsetHeight)/2);}}
 }
 function close(){opened=false;menu.hidden=true;trigger.setAttribute('aria-expanded','false');document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',keyboard);document.removeEventListener('focusin',focusOutside);window.removeEventListener('resize',position);window.removeEventListener('scroll',position,true);}
 trigger.addEventListener('click',()=>opened?close():open(true));
 trigger.addEventListener('keydown',event=>{if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();open(true);}});
 update([]);
 return {element,trigger,get value(){return multiple?[...selected]:(selected[0]||'');},get values(){return [...selected];},setValue(value,{notify=false}={}){update(value,notify);},setDisabledValues(values){disabledValues=new Set(values.map(String));update(selected);},setError(message){error.textContent=message;error.hidden=!message;trigger.setAttribute('aria-invalid',message?'true':'false');},focus(){trigger.focus();},close,destroy(){close();element.remove();}};
}
