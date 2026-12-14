import { useEffect } from "react";
import toast from "react-hot-toast";
import { fetchClassContentReuseBlueprint } from "../../api/lmsClient";

const channelName = "moly-course:quiz-updated";

export function notifyQuizChange(classId) {
  if (!classId || !window.BroadcastChannel) return;
  const channel = new BroadcastChannel(channelName);
  channel.postMessage(String(classId));
  channel.close();
}

// Refresh the source data without recreating the teacher's session mappings.
export default function useSourceQuizRefresh(classId, sourceClassId, setBlueprint, setPreviewData, setStep) {
  useEffect(() => {
    if (!classId || !sourceClassId || !window.BroadcastChannel) return;
    const channel = new BroadcastChannel(channelName);
    let revision = 0;
    channel.onmessage = async ({ data }) => {
      if (data !== String(sourceClassId)) return;
      const current = ++revision;
      try {
        const response = await fetchClassContentReuseBlueprint(classId, sourceClassId);
        if (current !== revision || !response?.data) return;
        setBlueprint(response.data);
        setPreviewData?.(null);
        setStep?.((step) => Math.min(step, 2));
      } catch {
        if (current === revision) toast.error("Không cập nhật được đề nguồn. Hãy mở lại học liệu trước khi sao chép.");
      }
    };
    return () => {
      revision++;
      channel.close();
    };
  }, [classId, sourceClassId, setBlueprint, setPreviewData, setStep]);
}
