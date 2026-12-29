import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ImageCropUploadDialog } from "@/components/cms/ImageCropUploadDialog";

vi.mock("react-easy-crop", () => ({
  default: () => <div data-testid="cropper" />,
}));

describe("ImageCropUploadDialog object URL cleanup", () => {
  let createObjectURLSpy: ReturnType<typeof vi.fn>;
  let revokeObjectURLSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    createObjectURLSpy = vi.fn(() => "blob:cms-preview-url");
    revokeObjectURLSpy = vi.fn();
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      writable: true,
      value: createObjectURLSpy,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      writable: true,
      value: revokeObjectURLSpy,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("revokes the preview blob URL when the dialog unmounts", async () => {
    const { unmount } = render(
      <ImageCropUploadDialog
        open={true}
        onOpenChange={vi.fn()}
        onUploaded={vi.fn()}
      />
    );

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input).not.toBeNull();

    const file = new File(["image-bytes"], "photo.jpg", { type: "image/jpeg" });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => {
      expect(createObjectURLSpy).toHaveBeenCalledTimes(1);
    });
    expect(revokeObjectURLSpy).not.toHaveBeenCalled();

    unmount();
    expect(revokeObjectURLSpy).toHaveBeenCalledWith("blob:cms-preview-url");
  });

  it("revokes the previous blob URL when another file is selected", async () => {
    createObjectURLSpy.mockReturnValueOnce("blob:first").mockReturnValueOnce("blob:second");
    render(
      <ImageCropUploadDialog
        open={true}
        onOpenChange={vi.fn()}
        onUploaded={vi.fn()}
      />
    );

    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File(["a"], "first.jpg", { type: "image/jpeg" })] },
    });
    await waitFor(() => expect(createObjectURLSpy).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole("button", { name: /Ganti File/i }));
    await waitFor(() => expect(revokeObjectURLSpy).toHaveBeenCalledWith("blob:first"));

    const nextInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(nextInput, {
      target: { files: [new File(["b"], "second.png", { type: "image/png" })] },
    });
    await waitFor(() => expect(createObjectURLSpy).toHaveBeenCalledTimes(2));
  });
});
