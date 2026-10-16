/** Native, keyboard-accessible checkbox with an optional supporting description. */
function createCheckbox({name,id='checkbox-'+name,label,description='',checked=false,disabled=false,compact=false,data={}}){
 const element=document.createElement('label');element.className='fxp-checkbox'+(compact?' fxp-checkbox--compact':'');element.htmlFor=id;
 const input=document.createElement('input');input.type='checkbox';input.id=id;input.name=name;input.defaultChecked=checked;input.disabled=disabled;
 for(const [key,value] of Object.entries(data))input.dataset[key]=value;
 const copy=document.createElement('span');copy.className='fxp-checkbox__copy';
 const title=document.createElement('span');title.id=id+'-label';title.className='fxp-checkbox__label';title.textContent=label;input.setAttribute('aria-labelledby',title.id);copy.append(title);
 if(description){
  const hint=document.createElement('span');hint.id=id+'-description';hint.className='fxp-checkbox__description';hint.textContent=description;
  input.setAttribute('aria-describedby',hint.id);copy.append(hint);
 }
 element.append(input,copy);return element;
}
