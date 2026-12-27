export function splitObjective(value: string, maxChars: number): string[] {
  const limit = Math.max(1, Math.floor(maxChars));
  const segments: string[] = [];
  let start = 0;

  function isHighSurrogate(code: number): boolean {
    return code >= 0xD800 && code <= 0xDBFF;
  }

  function isLowSurrogate(code: number): boolean {
    return code >= 0xDC00 && code <= 0xDFFF;
  }

  function breakBefore(text: string, from: number, to: number): number {
    const window = Math.min(200, Math.floor((to - from) / 4));
    if (window < 1) return to;
    let word = -1;
    for (let position = to - 1; position >= to - window && position > from; position -= 1) {
      const character = text.charAt(position);
      if (character === '\n' || '。！？…；;.!?'.indexOf(character) !== -1) return position + 1;
      if (word === -1 && character.trim() === '') word = position;
    }
    return word === -1 ? to : word + 1;
  }

  while (start < value.length) {
    const remaining = value.length - start;
    const remainingSegments = Math.ceil(remaining / limit);
    let end = start + Math.ceil(remaining / remainingSegments);
    if (end < value.length) {
      end = breakBefore(value, start, end);
      if (isHighSurrogate(value.charCodeAt(end - 1)) && isLowSurrogate(value.charCodeAt(end))) end -= 1;
      if (end <= start) end = start + 1;
    }
    segments.push(value.slice(start, end));
    start = end;
  }
  return segments;
}

export function shardCountFor(value: string, maxChars: number): number {
  return splitObjective(value, maxChars).length;
}

export function shardsSource(): string {
  return `const splitObjective = ${splitObjective.toString()};`;
}
