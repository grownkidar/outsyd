const languages = /^(javascript|typescript|json|bash|shell|sh|sql|python|css|html|yaml|xml|jsx|tsx)$/i;
const matcher = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*|--[^\n]*)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b(?:const|let|return|new|function|async|await|import|export|from|if|else|true|false|null|undefined|class|select|insert|update|create|where|join|def|with|for|while|echo|curl)\b)|(\b\d+(?:\.\d+)?\b)/gi;

export function highlight(code,language) {
  if (!languages.test(language) || code.length>18000) return [{text:code}];
  const segments = [];
  let previous=0;
  for (const match of code.matchAll(matcher)) {
    if (match.index>previous) segments.push({text:code.slice(previous,match.index)});
    const kind = match[1] ? 'comment' : match[2] ? 'string' : match[3] ? 'keyword' : 'number';
    segments.push({text:match[0],kind});
    previous=match.index+match[0].length;
  }
  if (previous<code.length) segments.push({text:code.slice(previous)});
  return segments;
}
