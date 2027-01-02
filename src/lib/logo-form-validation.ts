type Field={name?:string;type?:string;minLength?:number;maxLength?:number;validity:Partial<ValidityState>};
const names:Record<string,string>={name:"Confirmed spelling",business:"What you offer",audience:"Your audience",personality:"How the brand should feel",use:"Where the logo will appear",publicTopic:"Public search terms",initials:"Letters to combine",scopeChoice:"Explore new options"};
export function logoValidationMessage(field:Field){
 const name=names[field.name??""]??"This field";
 if(field.type==="checkbox")return field.name==="scopeChoice"?"Confirm that you want to explore new options before generating your logos.":"Confirm the consent checkbox before generating your logos.";
 if(field.validity.valueMissing)return name+" is required. Complete it before generating your logos.";
 if(field.validity.tooShort)return name+" needs at least "+field.minLength+" characters.";
 if(field.validity.tooLong)return name+" must be "+field.maxLength+" characters or fewer.";
 return "Check "+name.toLowerCase()+" before generating your logos.";
}
export function revealLogoValidation(form:HTMLFormElement){
 const field=form.querySelector<HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement>("input:invalid,textarea:invalid,select:invalid");
 if(!field)return "Review the highlighted field before generating your logos.";
 const detail=field.closest("details");if(detail)detail.open=true;
 field.focus();
 return logoValidationMessage(field);
}
