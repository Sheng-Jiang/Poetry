import React, { useState } from 'react';
import SharePreviewModal from './SharePreviewModal';

interface ShareButtonProps {
  generate: () => Promise<Blob>;
  filename: string;
  shareTitle: string;
  shareText: string;
  className?: string;
  children: React.ReactNode;
}

const ShareButton: React.FC<ShareButtonProps> = ({
  generate,
  filename,
  shareTitle,
  shareText,
  className,
  children,
}) => {
  const [status, setStatus] = useState<'idle' | 'generating' | 'error'>('idle');
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);

  const handleClick = async () => {
    setStatus('generating');
    let blob: Blob;
    try {
      blob = await generate();
    } catch {
      setStatus('error');
      return;
    }
    setStatus('idle');

    const file = new File([blob], filename, { type: 'image/png' });
    const canUseNativeShare =
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({ files: [file] });

    if (canUseNativeShare) {
      try {
        await navigator.share({ files: [file], title: shareTitle, text: shareText });
        return;
      } catch {
        // User cancelled the native share sheet, or it failed — fall through
        // to the preview modal rather than treating this as an error.
      }
    }

    setPreviewBlob(blob);
  };

  return (
    <>
      <button
        type="button"
        className={className}
        onClick={handleClick}
        disabled={status === 'generating'}
      >
        {status === 'generating' ? '生成中…' : status === 'error' ? '生成失败，重试' : children}
      </button>
      {previewBlob && (
        <SharePreviewModal
          blob={previewBlob}
          filename={filename}
          onClose={() => setPreviewBlob(null)}
        />
      )}
    </>
  );
};

export default ShareButton;
