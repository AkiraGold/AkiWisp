export const formsSkill = {
  id: "forms",
  fence: "ui",
  stickyFence: /```ui[\s\S]*"type"\s*:\s*"form"/i,
  triggers: [
    /\b(questionnaire|survey|configurator|fill (?:this |out )?form|form (?:fields?|submission))\b/i,
    /^Form submission\b/i,
  ],
  body:
    "Interactive questionnaires/configurators → ```ui form node: " +
    "{\"type\":\"form\",\"title?\",\"fields\":[{\"name\",\"label\",\"control\":\"text|textarea|number|radio|select|checks|slider\",\"options?\",\"value?\",\"placeholder?\",\"min?\",\"max?\",\"step?\"}]," +
    "\"actions\":[{\"label\",\"action\":\"send|copy|press\",\"variant?\"}]}. " +
    "Choose actions from the user request (send filled answers into chat, copy to clipboard, or both). " +
    "When a user message starts with \"Form submission\", treat it as completed answers: continue the task with those values (recommend, summarize, plan, etc.). " +
    "Do NOT re-emit the same ```ui form unless the user asks to change the form itself.",
};
