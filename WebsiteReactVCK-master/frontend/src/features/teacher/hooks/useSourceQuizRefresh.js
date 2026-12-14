import { useEffect, useState } from "react";
import { applyQuizRevisions } from "../components/classWorkspace/contentReuseUtils";
import toast from "react-hot-toast";
import { fetchClassContentReuseBlueprint } from "../../api/lmsClient";

const channelName = "moly-course:quiz-updated";

export function notifyQuizChange(classId, reuseId, replacement) {
  if (!classId || !window.BroadcastChannel) return;
  const channel = new BroadcastChannel(channelName);
  channel.postMessage({ classId: String(classId), reuseId, replacement });
  channel.close();
}

// Refresh the source data without recreating the teacher's session mappings.
export default function useSourceQuizRefresh(classId, sourceClassId, setBlueprint, setPreviewData, setStep) {
  const [reuseId] = useState(() => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-"));
  useEffect(() => {
    if (!classId || !sourceClassId || !window.BroadcastChannel) return;
    const channel = new BroadcastChannel(channelName);
    let revision = 0;
    const revisions = new Map();
    channel.onmessage = async ({ data }) => {
      if (data?.classId !== String(sourceClassId) || (data.reuseId && data.reuseId !== reuseId)) return;
      if (data.replacement) {
        const originalId = Number(data.replacement.originalId);
        const draftId = Number(data.replacement.draftId);
        if (!originalId || !draftId || originalId === draftId) return;
        revisions.set(originalId, draftId);
        const currentRevisions = new Map(revisions);
        setBlueprint(prev => applyQuizRevisions(prev, currentRevisions));
        toast.success("Đã chọn bản sửa #" + draftId + " thay cho đề gốc #" + originalId + " khi sao chép.");
      }
      setPreviewData?.(null);
      setStep?.((step) => Math.min(step, 2));
      const current = ++revision;
      try {
        const response = await fetchClassContentReuseBlueprint(classId, sourceClassId);
        if (current !== revision || !response?.data) return;
        setBlueprint(applyQuizRevisions(response.data, revisions));
      } catch {
        if (current === revision) toast.error("Không cập nhật được đề nguồn. Hãy mở lại học liệu trước khi sao chép.");
      }
    };
    return () => {
      revision++;
      channel.close();
    };
  }, [classId, sourceClassId, setBlueprint, setPreviewData, setStep, reuseId]);
  return reuseId;
}
