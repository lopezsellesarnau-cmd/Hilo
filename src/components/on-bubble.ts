import { createContext, useContext } from 'react';

/**
 * True inside the onboarding's grey speech bubble. Fields, chips, code boxes and outline buttons
 * turn white there (grey on grey would disappear) and lose their outline.
 */
export const OnBubble = createContext(false);
export const useOnBubble = () => useContext(OnBubble);
