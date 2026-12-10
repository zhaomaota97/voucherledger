import { createContext } from 'react';

export const GlobalContext = createContext<{
  lang?: string;
  theme?: string;
  setTheme?: (value: string) => void;
}>({});
