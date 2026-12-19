import { useEffect, useState } from 'react';
import { isSignedIn, onAuthChange } from './session';

export function useSignedIn() {
  const [signedIn, setSignedIn] = useState(isSignedIn);
  useEffect(() => {
    const off = onAuthChange(setSignedIn);
    return () => {
      off();
    };
  }, []);
  return signedIn;
}
