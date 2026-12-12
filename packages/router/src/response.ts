/** Release a response we will not send. Cancellation can wait on a tee's other branch. */
export const discardBody = (response?: Response) => {
  if (response?.body && !response.bodyUsed)
    void response.body.cancel().catch(() => {});
};
