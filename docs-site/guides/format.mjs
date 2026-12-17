export const section = (title,...blocks)=>({type:'section',title,blocks});
export const steps = (...items)=>({type:'steps',items});
export const list = (...items)=>({type:'list',items});
export const table = (headers,...rows)=>({type:'table',headers,rows});
export const code = (language,text)=>({type:'code',language,text});
export const related = (...slugs)=>({type:'related',slugs});
export const screenshot = (name,caption)=>({type:'screenshot',name,caption});
