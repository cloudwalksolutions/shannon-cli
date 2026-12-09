const SAFE_UNQUOTED = /^[\w@%+=:,./-]+$/;

const QUOTES = ["'", '"'];

const DOUBLE_QUOTE_ESCAPABLE = ['"', "\\"];

const quoteIfNeeded = (part: string) => (SAFE_UNQUOTED.test(part) ? part : `'${part.replaceAll("'", "'\\''")}'`);

export const quoteCommand = (parts: string[]) => parts.map(quoteIfNeeded).join(" ");

function isEscapable(quote: string | undefined, next: string | undefined): boolean {
  if (next === undefined) return false;
  return quote === undefined || (quote === '"' && DOUBLE_QUOTE_ESCAPABLE.includes(next));
}

export function splitTypedCommand(text: string): string[] | undefined {
  const parts: string[] = [];
  let part: string | undefined;
  let quote: string | undefined;
  const appendToPart = (chars: string) => {
    part = (part ?? "") + chars;
  };
  const finishPart = () => {
    if (part !== undefined) parts.push(part);
    part = undefined;
  };
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (char === "\\" && isEscapable(quote, text[index + 1])) appendToPart(text[++index]);
    else if (char === quote) quote = undefined;
    else if (quote !== undefined) appendToPart(char);
    else if (QUOTES.includes(char)) {
      quote = char;
      appendToPart("");
    } else if (/\s/.test(char)) finishPart();
    else appendToPart(char);
  }
  finishPart();
  return quote === undefined ? parts : undefined;
}
