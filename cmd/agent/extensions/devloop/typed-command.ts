const NEEDS_NO_QUOTES = /^[\w@%+=:,./-]+$/;

const QUOTES = ["'", '"'];

const ESCAPED_INSIDE_DOUBLE_QUOTES = ['"', "\\"];

const quoteIfNeeded = (part: string) => (NEEDS_NO_QUOTES.test(part) ? part : `'${part.replaceAll("'", "'\\''")}'`);

export const quoteCommand = (parts: string[]) => parts.map(quoteIfNeeded).join(" ");

function escapesTheNext(quote: string | undefined, next: string | undefined): boolean {
  if (next === undefined) return false;
  return quote === undefined || (quote === '"' && ESCAPED_INSIDE_DOUBLE_QUOTES.includes(next));
}

export function splitTypedCommand(typed: string): string[] | undefined {
  const parts: string[] = [];
  let part: string | undefined;
  let quote: string | undefined;
  const add = (text: string) => {
    part = (part ?? "") + text;
  };
  const endThePart = () => {
    if (part !== undefined) parts.push(part);
    part = undefined;
  };
  for (let at = 0; at < typed.length; at++) {
    const char = typed[at];
    if (char === "\\" && escapesTheNext(quote, typed[at + 1])) add(typed[++at]);
    else if (char === quote) quote = undefined;
    else if (quote !== undefined) add(char);
    else if (QUOTES.includes(char)) {
      quote = char;
      add("");
    } else if (/\s/.test(char)) endThePart();
    else add(char);
  }
  endThePart();
  return quote === undefined ? parts : undefined;
}
