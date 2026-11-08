import type { Document, DocumentText, DocumentType, Page, PageQuery, ProcessingStatus } from "@/types/api";

import { api, fetchBlob, uploadForm, type UploadOptions } from "./api-client";

export type DocumentsQuery = PageQuery & {
  request_id?: string;
  document_type?: DocumentType;
  processing_status?: ProcessingStatus;
  search?: string;
};

export interface UploadDocumentInput {
  file: File;
  documentType: DocumentType;
  requestId?: string | null;
}

export const documentsApi = {
  list: (query: DocumentsQuery = {}) => api.get<Page<Document>>("/documents", { query }),
  get: (id: string) => api.get<Document>(`/documents/${id}`),
  text: (id: string) => api.get<DocumentText>(`/documents/${id}/text`),
  upload: ({ file, documentType, requestId }: UploadDocumentInput, options?: UploadOptions) => {
    const form = new FormData();
    form.append("file", file, file.name);
    form.append("document_type", documentType);
    if (requestId) form.append("request_id", requestId);
    return uploadForm<Document>("/documents/upload", form, options);
  },
  reprocess: (id: string) => api.post<Document>(`/documents/${id}/process`),
  delete: (id: string) => api.delete(`/documents/${id}`),
  download: (id: string) => fetchBlob(`/documents/${id}/download`),
};
