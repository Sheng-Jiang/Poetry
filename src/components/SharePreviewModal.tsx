import React, { useEffect, useState } from 'react';

interface SharePreviewModalProps {
  blob: Blob;
  filename: string;
  onClose: () => void;
}

const SharePreviewModal: React.FC<SharePreviewModalProps> = ({ blob, filename, onClose }) => {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [blob]);

  if (!url) return null;

  return (
    <div className="share-preview-overlay" onClick={onClose}>
      <div className="share-preview-modal" onClick={(e) => e.stopPropagation()}>
        <img src={url} alt="分享图片预览" className="share-preview-image" />
        <p className="share-preview-hint">长按图片保存，然后分享到微信/小红书</p>
        <div className="share-preview-actions">
          <a href={url} download={filename} className="share-preview-download">
            下载图片
          </a>
          <button type="button" className="share-preview-close" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
};

export default SharePreviewModal;
