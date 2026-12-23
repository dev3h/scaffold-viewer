# Scaffold Viewer

AI agent (opencode, Kilo, omp) gửi code gợi ý thành **file ảo** thay vì ghi vào dự án. Bạn đọc trên trình duyệt tại `http://127.0.0.1:4777` rồi tự code theo.

## Yêu cầu
Node 22 trở lên, git, và ít nhất một CLI agent.

## Phát hành
GitHub Actions (`.github/workflows/release.yml`) tự build và đính kèm file `.tgz` vào Release mỗi khi bạn push tag `v*`.

```bash
git add .
git commit -m "release 0.1.0"
git tag v0.1.0
git push origin HEAD --tags
```
Repo cần để public để `npx` tải được file Release. Không cần commit `web/dist`.

## Cài trên máy mới
Chỉ cần thêm cấu hình bên dưới. CLI sẽ tự tải gói và khởi động server.

### opencode: `~/.config/opencode/opencode.json`
```jsonc
{
  "mcp": {
    "scaffold": {
      "type": "local",
      "command": ["npx", "-y", "--package=https://github.com/Dev3h/scaffold-viewer/releases/download/v0.1.0/scaffold-viewer-0.1.0.tgz", "scaffold-viewer", "--stdio"],
      "enabled": true,
      "timeout": 60000
    }
  },
  "agent": {
    "scaffold": {
      "mode": "primary",
      "prompt": "Không tạo hay sửa file trong dự án. File mới thì gửi qua propose_file. File đã có thì đọc trước rồi gửi qua propose_change, mỗi chỗ sửa một lần, old_code chép nguyên văn. Dùng cùng một tên task. Chỗ để người dùng tự làm thì ghi // TODO(bạn).",
      "permission": { "edit": "deny", "bash": "deny", "task": "deny" }
    }
  }
}
```

### Kilo: `~/.config/kilo/kilo.jsonc`
Dùng cùng nội dung với opencode.

### omp: `~/.omp/agent/mcp.json`
```json
{
  "mcpServers": {
    "scaffold": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "--package=https://github.com/Dev3h/scaffold-viewer/releases/download/v0.1.0/scaffold-viewer-0.1.0.tgz", "scaffold-viewer", "--stdio"],
      "timeout": 60000
    }
  }
}
```
Cấu hình này không chặn omp ghi file. Muốn chặn chắc chắn thì chạy omp trong Docker và mount dự án chỉ đọc (`:ro`).

## Sử dụng
1. Mở CLI trong dự án, chọn agent `scaffold` (opencode: phím Tab).
2. Giao task và đặt tên, ví dụ: `Gợi ý sườn chức năng tìm kiếm sản phẩm. Tên task: product-search`
3. Mở `http://127.0.0.1:4777`.

Trên trang xem:
- **Mã nguồn:** bấm tên hàm hoặc import để nhảy tới định nghĩa. Rê vào nhãn `nơi gọi / gọi` để xem chi tiết.
- **Sơ đồ gọi hàm:** bấm node để xem quan hệ, bấm đúp để mở code, kéo để di chuyển.
- **Gợi ý sửa:** xem diff của file đã có.
- **Đã đọc / Xóa task:** theo dõi tiến độ, dọn task đã xong.

Trang xem sống cùng CLI. Muốn xem lại khi đã tắt CLI:
```bash
npx -y --package=https://github.com/Dev3h/scaffold-viewer/releases/download/v0.1.0/scaffold-viewer-0.1.0.tgz scaffold-viewer
```

## Dữ liệu
- File ảo: `~/.scaffold/<task>/`
- Gợi ý sửa: `~/.scaffold-changes/<task>/`

Dữ liệu chỉ nằm trên từng máy, không đồng bộ. Hai dự án dùng trùng tên task sẽ bị gộp chung.

## Cập nhật phiên bản
Tăng `version` trong `package.json`, commit, tạo tag cùng số, push, rồi đổi số phiên bản trong URL ở cấu hình.

## Lỗi thường gặp
- **CLI báo timeout lần đầu:** chạy sẵn lệnh `npx` ở trên một lần để tải gói, hoặc `npm install -g https://github.com/Dev3h/scaffold-viewer/releases/download/v0.1.0/scaffold-viewer-0.1.0.tgz` rồi đổi lệnh trong cấu hình thành `scaffold-viewer --stdio`.
- **Cổng 4777 đã bị dùng:** tắt server cũ đang chạy tay.
- **Không tải được gói:** kiểm tra repo đang public và workflow đã chạy xong.

## Giới hạn
Sơ đồ chỉ phân tích các file ảo trong task. Chưa hỗ trợ Blade, `Route::apiResource`, binding interface và facade.