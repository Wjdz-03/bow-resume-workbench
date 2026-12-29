import fs from "node:fs";
import path from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { SegmentedControl } from "@/components/ui/segmented-control";

describe("Apple HIG UI primitives", () => {
  it("SegmentedControl renders options, tracks aria-pressed, fires onValueChange, and supports Arrow key navigation", () => {
    const onValueChange = vi.fn();
    render(
      <SegmentedControl
        ariaLabel="视图切换"
        value="list"
        onValueChange={onValueChange}
        options={[
          { value: "list", label: "投递进度" },
          { value: "compare", label: "Offer 对比" },
        ]}
      />,
    );

    const listBtn = screen.getByRole("button", { name: "投递进度" });
    const compareBtn = screen.getByRole("button", { name: "Offer 对比" });
    expect(listBtn).toHaveAttribute("aria-pressed", "true");
    expect(compareBtn).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(compareBtn);
    expect(onValueChange).toHaveBeenCalledWith("compare");

    listBtn.focus();
    fireEvent.keyDown(screen.getByRole("group", { name: "视图切换" }), {
      key: "ArrowRight",
    });
    expect(document.activeElement).toBe(compareBtn);
  });

  it("Button uses Apple 4-role classes with tactile press feedback and zero legacy neon classes", () => {
    const { container } = render(
      <div>
        <Button>保存修改</Button>
        <Button variant="tinted">辅助操作</Button>
        <Button variant="destructive">删除</Button>
        <Button variant="accent">兼容别名</Button>
      </div>,
    );

    const buttons = container.querySelectorAll("button");
    expect(buttons).toHaveLength(4);
    expect(buttons[0].className).toContain("bg-brand");
    expect(buttons[0].className).toContain("active:scale-[0.98]");
    expect(buttons[0].className).not.toContain("bow-cta-gradient");
    expect(buttons[1].className).toContain("bg-brand-soft");
    expect(buttons[1].className).toContain("text-accent-text");
    expect(buttons[2].className).toContain("--bow-destructive");
    expect(buttons[3].className).not.toContain("bow-rose-pill");
  });

  it("applies Liquid Glass strictly to floating PopoverContent and keeps Card & DialogContent opaque", () => {
    const { container } = render(
      <div>
        <Card>
          <CardHeader>
            <CardTitle>内容卡片</CardTitle>
          </CardHeader>
          <CardContent>正文内容</CardContent>
        </Card>
        <Popover open>
          <PopoverTrigger asChild>
            <button type="button">触发</button>
          </PopoverTrigger>
          <PopoverContent>浮层内容</PopoverContent>
        </Popover>
        <Dialog open>
          <DialogContent>
            <DialogTitle>弹窗标题</DialogTitle>
            <DialogDescription>弹窗说明</DialogDescription>
          </DialogContent>
        </Dialog>
      </div>,
    );

    const cardEl = container.firstElementChild?.firstElementChild as HTMLElement;
    expect(cardEl.className).toContain("bg-surface");
    expect(cardEl.className).not.toContain("bow-glass");
    expect(cardEl.className).not.toContain("backdrop-blur");

    const popoverText = screen.getByText("浮层内容");
    expect(popoverText.className).toContain("bow-glass");

    const dialogEl = screen.getByRole("dialog");
    expect(dialogEl.className).toContain("bg-surface");
    expect(dialogEl.className).not.toContain("bow-glass");

    const uiDir = path.resolve(__dirname, "../components/ui");
    expect(fs.readFileSync(path.join(uiDir, "card.tsx"), "utf8")).not.toContain("bg-white");
  });
});
