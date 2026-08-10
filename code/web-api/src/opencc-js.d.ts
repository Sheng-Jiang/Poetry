declare module 'opencc-js' {
  /** Returns a converter function, e.g. Converter({ from: 't', to: 'cn' }). */
  export function Converter(options: {
    from: string;
    to: string;
  }): (text: string) => string;
}
