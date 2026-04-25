'use client';

import { useEffect, useState } from 'react';

import api from '@/services/api';

type AuthorizedImageProps = {
  src?: string | null;
  alt: string;
  className?: string;
  width?: number;
  height?: number;
};

export default function AuthorizedImage({
  src,
  alt,
  className,
  width,
  height,
}: AuthorizedImageProps) {
  const [objectUrl, setObjectUrl] = useState('');

  useEffect(() => {
    let cancelled = false;
    let localUrl = '';

    if (!src) {
      setObjectUrl('');
      return;
    }
    if (src.startsWith('blob:')) {
      setObjectUrl(src);
      return;
    }

    void api
      .get(src, { responseType: 'blob' })
      .then((res) => {
        if (cancelled) return;
        localUrl = URL.createObjectURL(res.data);
        setObjectUrl(localUrl);
      })
      .catch(() => {
        if (!cancelled) setObjectUrl('');
      });

    return () => {
      cancelled = true;
      if (localUrl) URL.revokeObjectURL(localUrl);
    };
  }, [src]);

  if (!objectUrl) return null;

  // eslint-disable-next-line @next/next/no-img-element
  return <img src={objectUrl} alt={alt} className={className} width={width} height={height} loading="lazy" />;
}
