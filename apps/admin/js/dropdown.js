/** Shared custom listbox, backed by a native select for form values and validation.
 * Safe to render with outerHTML. Call syncDropdowns(root) after assigning values in code.
 */
function createDropdown({id,name,options=[],placeholder='Select an option',required=false,disabled=false,value='',describedBy=''}){
 const element=document.createElement('div');element.className='fxp-dropdown';
 const select=document.createElement('select');select.className='fxp-dropdown__native';select.id=id;select.name=name;select.required=required;select.disabled=disabled;select.tabIndex=-1;select.setAttribute('aria-hidden','true');
 if(describedBy)select.setAttribute('aria-describedby',describedBy);
 const empty=document.createElement('option');empty.value='';empty.textContent=placeholder;select.append(empty);
 for(const option of options){const item=typeof option==='string'?{value:option,label:option}:option;const node=document.createElement('option');node.value=item.value;node.textContent=item.label;node.disabled=!!item.disabled;if(String(item.value)===String(value))node.defaultSelected=true;select.append(node)}
 const trigger=document.createElement('button');trigger.type='button';trigger.id=id+'-trigger';trigger.className='fxp-dropdown__trigger';trigger.setAttribute('role','combobox');trigger.setAttribute('aria-haspopup','listbox');trigger.setAttribute('aria-expanded','false');trigger.setAttribute('aria-controls',id+'-menu');trigger.disabled=disabled;
 const summary=document.createElement('span');summary.id=id+'-summary';summary.className='fxp-dropdown__summary';summary.textContent=select.selectedOptions[0]?.textContent||placeholder;
 const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');icon.setAttribute('class','fxp-dropdown__arrow');icon.setAttribute('viewBox','0 0 20 20');icon.setAttribute('fill','none');icon.setAttribute('aria-hidden','true');icon.setAttribute('focusable','false');
 const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d','m6 8 4 4 4-4');path.setAttribute('stroke','currentColor');path.setAttribute('stroke-width','1.7');path.setAttribute('stroke-linecap','round');path.setAttribute('stroke-linejoin','round');icon.append(path);trigger.append(summary,icon);
 const menu=document.createElement('div');menu.id=id+'-menu';menu.className='fxp-dropdown__menu';menu.setAttribute('role','listbox');menu.hidden=true;
 element.append(select,trigger,menu);return element;
}
function syncDropdowns(root=document){
 const wrappers=[...(root.matches?.('.fxp-dropdown')?[root]:[]),...root.querySelectorAll('.fxp-dropdown')];
 for(const wrapper of wrappers){
  const select=wrapper.querySelector('select'),trigger=wrapper.querySelector('.fxp-dropdown__trigger'),summary=wrapper.querySelector('.fxp-dropdown__summary'),menu=wrapper.querySelector('.fxp-dropdown__menu');if(!select||!trigger)continue;
  const text=select.selectedOptions[0]?.textContent||'Select an option';if(summary.textContent!==text)summary.textContent=text;
  trigger.disabled=select.disabled;trigger.classList.toggle('is-placeholder',!select.value);trigger.setAttribute('aria-invalid',select.getAttribute('aria-invalid')||'false');trigger.setAttribute('aria-required',String(select.required));
  const label=select.labels?.[0];if(label){if(!label.id)label.id=select.id+'-label';trigger.setAttribute('aria-labelledby',label.id+' '+summary.id);menu.setAttribute('aria-labelledby',label.id)}else{trigger.setAttribute('aria-label',select.name||'Select an option');menu.setAttribute('aria-label',select.name||'Options')}
  if(select.getAttribute('aria-describedby'))trigger.setAttribute('aria-describedby',select.getAttribute('aria-describedby'));
 }
}
// Delegation keeps cloned fields and repeating language rows on the same component.
(()=>{
 let active=null,index=-1,search='',searchTimer;
 const parts=wrapper=>({wrapper,select:wrapper.querySelector('select'),trigger:wrapper.querySelector('.fxp-dropdown__trigger'),menu:wrapper.querySelector('.fxp-dropdown__menu')});
 const choices=()=>active?[...active.menu.querySelectorAll('[role=option]:not([aria-disabled=true])')]:[];
 function position(){if(!active)return;const {trigger,menu}=active,r=trigger.getBoundingClientRect(),edge=12,gap=6;const below=innerHeight-r.bottom-gap-edge,above=r.top-gap-edge,flip=below<240&&above>below;menu.style.width=Math.min(r.width,document.documentElement.clientWidth-edge*2)+'px';menu.style.left=Math.max(edge,Math.min(r.left,document.documentElement.clientWidth-menu.offsetWidth-edge))+'px';menu.style.maxHeight=Math.max(0,Math.min(300,flip?above:below))+'px';menu.style.top=flip?'auto':Math.max(edge,r.bottom+gap)+'px';menu.style.bottom=flip?Math.max(edge,innerHeight-r.top+gap)+'px':'auto'}
 function close(){if(!active)return;active.menu.hidden=true;active.trigger.setAttribute('aria-expanded','false');active.trigger.removeAttribute('aria-activedescendant');active=null;index=-1;search='';clearTimeout(searchTimer);window.removeEventListener('resize',position);window.removeEventListener('scroll',position,true)}
 function highlight(next){const rows=choices();if(!rows.length)return;index=(next+rows.length)%rows.length;for(const row of rows)row.classList.remove('is-highlighted');const row=rows[index];row.classList.add('is-highlighted');active.trigger.setAttribute('aria-activedescendant',row.id);row.scrollIntoView({block:'nearest'})}
 function open(wrapper,last=false){close();syncDropdowns(wrapper);const context=parts(wrapper);if(context.select.disabled)return;active=context;const {select,menu,trigger}=active;menu.replaceChildren();
  [...select.options].filter(option=>option.value!=='').forEach((option,i)=>{const row=document.createElement('div');row.id=select.id+'-option-'+i;row.className='fxp-dropdown__option';row.setAttribute('role','option');row.setAttribute('aria-selected',String(option.selected));row.setAttribute('aria-disabled',String(option.disabled));row.dataset.value=option.value;row.textContent=option.textContent;menu.append(row)});
  menu.hidden=false;trigger.setAttribute('aria-expanded','true');position();const rows=choices();const selected=rows.findIndex(row=>row.dataset.value===select.value);highlight(selected>=0?selected:last?rows.length-1:0);window.addEventListener('resize',position);window.addEventListener('scroll',position,true);
 }
 function choose(row){if(!active||row.getAttribute('aria-disabled')==='true')return;const {select,trigger,wrapper}=active;const changed=select.value!==row.dataset.value;select.value=row.dataset.value;close();syncDropdowns(wrapper);trigger.focus();if(changed){select.dispatchEvent(new Event('input',{bubbles:true}));select.dispatchEvent(new Event('change',{bubbles:true}))}}
 document.addEventListener('click',event=>{const row=event.target.closest('.fxp-dropdown__option');if(row){choose(row);return}const trigger=event.target.closest('.fxp-dropdown__trigger');if(trigger){const wrapper=trigger.closest('.fxp-dropdown');active?.wrapper===wrapper?close():open(wrapper)}});
 document.addEventListener('pointerdown',event=>{if(active&&!active.wrapper.contains(event.target))close();if(event.target.closest('.fxp-dropdown__option'))event.preventDefault()});
 document.addEventListener('focusin',event=>{if(event.target.matches('.fxp-dropdown__native')){syncDropdowns(event.target.parentElement);event.target.parentElement.querySelector('.fxp-dropdown__trigger').focus();return}if(active&&!active.wrapper.contains(event.target))close()});
 document.addEventListener('keydown',event=>{const trigger=event.target.closest('.fxp-dropdown__trigger');if(!trigger||trigger.disabled)return;const wrapper=trigger.closest('.fxp-dropdown');const isOpen=active?.wrapper===wrapper;
  if(['ArrowDown','ArrowUp','Home','End','Enter',' '].includes(event.key)){event.preventDefault();if(!isOpen){open(wrapper,event.key==='ArrowUp');if(event.key==='Home')highlight(0);if(event.key==='End')highlight(choices().length-1);return}const rows=choices();if(event.key==='ArrowDown')highlight(index+1);else if(event.key==='ArrowUp')highlight(index-1);else if(event.key==='Home')highlight(0);else if(event.key==='End')highlight(rows.length-1);else if(rows[index])choose(rows[index]);return}
  if(event.key==='Escape'&&isOpen){event.preventDefault();close();trigger.focus();return}if(event.key==='Tab'){close();return}
  if(event.key.length===1&&!event.ctrlKey&&!event.metaKey&&!event.altKey){event.preventDefault();if(!isOpen)open(wrapper);search+=event.key.toLowerCase();clearTimeout(searchTimer);searchTimer=setTimeout(()=>search='',600);const rows=choices();const match=rows.findIndex(row=>row.textContent.toLowerCase().startsWith(search));if(match>=0)highlight(match)}
 });
 document.addEventListener('change',event=>{if(event.target.matches('.fxp-dropdown__native'))syncDropdowns(event.target.parentElement)});
 document.addEventListener('reset',event=>queueMicrotask(()=>syncDropdowns(event.target)));
 new MutationObserver(records=>{for(const record of records){if(record.type==='attributes'&&record.target.matches('.fxp-dropdown__native'))syncDropdowns(record.target.parentElement);for(const node of record.addedNodes)if(node.nodeType===1&&(node.matches('.fxp-dropdown')||node.querySelector('.fxp-dropdown')))syncDropdowns(node)}}).observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled','aria-invalid']});
})();
