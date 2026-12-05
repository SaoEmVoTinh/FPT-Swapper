# SECURITY REVIEW SUPPLEMENT – FPT SWAPPER

- **Ngày thực hiện:** 2026-12-05
- **Nhánh kiểm tra:** `develop` (HEAD: `e3ce2f5`)
- **Phạm vi:** Đánh giá bảo mật độc lập bổ sung trên mã nguồn local (`backend/` FastAPI + `frontend/` Next.js + cấu hình triển khai)
- **Nguyên tắc thực hiện:** Chỉ review và lập báo cáo (không chỉnh sửa mã nguồn trong giai đoạn này); không kiểm thử phá hoại, không ghi secret hay dữ liệu cá nhân thật vào tài liệu.

---

## 1. Nguồn đối chiếu trước khi review

1. **`docs/security/SECURITY_REVIEW.md`:** **Không tìm thấy** trong repository (thư mục `docs/` hiện chỉ có `docs/ARCHITECTURE_DIAGRAMS.md`). Báo cáo này được thực hiện độc lập dựa trên mã nguồn hiện tại và lịch sử commit.
2. **Backlog bảo mật:** Không có file backlog riêng trong repository.
3. **Lịch sử commit bảo mật liên quan đã đối chiếu:**
   - `e3ce2f5` (`fix(security): harden OWASP T01-T08 auth, session, IDOR, RBAC, isolation, and headers`) — đã khắc phục một phần quan trọng của FSW-02, FSW-03, FSW-04, FSW-06, FSW-07 và lỗi leo thang quyền `bulk_update_user_status`.
   - `03a6a4b` (`feat(auth,privacy): switch to username-only accounts without collecting email or student ID`) — thiết kế có chủ đích cho phép dùng username tự chọn (không thu thập email trường/MSSV bắt buộc).

---

## 2. Threat Model ngắn

### 2.1. Tài sản cần bảo vệ (Assets)
1. **Danh tính & tài khoản sinh viên:** `students.email` (username/handle), `student_code`, `password_hash`, `totp_secret`, trạng thái tài khoản (`ACTIVE`/`SUSPENDED`/`CLOSED`).
2. **Dữ liệu riêng tư & mối quan hệ:** hồ sơ sinh viên, danh sách chặn (`student_blocks`), yêu cầu đổi lớp (`matching_requests`), quan hệ ghép đôi (`matches`, `three_way_swap_proposals`).
3. **Nội dung hội thoại & thông báo:** tin nhắn 1-1 / nhóm 3 bên (`conversations`, `messages`), thông báo hệ thống (`notifications`), đăng ký Web Push (`push_subscriptions`).
4. **Quyền quản trị & tính toàn vẹn học vụ:** vai trò `SUPER_ADMIN` / `ADMIN` / `MODERATOR`, nhật ký kiểm toán (`audit_logs`), danh mục lớp/TKB (`academic_classes`, `class_schedules`).

### 2.2. Đối tượng đe dọa (Threat Actors)
- **Người dùng ẩn danh / bên ngoài trường:** không đăng nhập, có thể truy cập endpoint công khai hoặc tự đăng ký tài khoản (do không bắt buộc xác minh email `@fpt.edu.vn`).
- **Sinh viên hợp lệ nhưng độc hại:** có tài khoản `ACTIVE`, cố gắng đọc dữ liệu tài khoản khác (IDOR), vượt rào campus/block, giả mạo tin nhắn hệ thống, spam chat/WebSocket hoặc gây DoS.
- **Sinh viên bị chặn (`Blocked User`):** cố gắng xem lại hồ sơ, gửi typing/message hoặc tương tác sau khi bị chặn.
- **Tài khoản Staff/Admin bị lộ phiên:** lạm dụng quyền điều phối (`MODERATOR`) hoặc vượt qua lớp bảo vệ 2FA / thu hồi phiên.

### 2.3. Ranh giới tin cậy (Trust Boundaries)
- **Browser ↔ Next.js (`frontend/`):** nhận input người dùng, quản lý HttpOnly Cookie (`access_token`, `refresh_token`), Service Worker (`public/sw.js`).
- **Next.js API Proxy (`/api/[...path]/route.ts`) ↔ FastAPI (`backend/`):** chuyển tiếp header, cookie và request body; nguồn IP thực phụ thuộc cấu hình proxy.
- **Browser ↔ FastAPI WebSocket (`/api/v1/ws`):** kết nối realtime sử dụng cookie hoặc `ws_ticket` qua query string.
- **FastAPI ↔ PostgreSQL (Supabase) / Redis / SMTP:** lưu trữ dữ liệu bền vững, fan-out Pub/Sub, gửi email thông báo.

---

## 3. Kết quả kiểm tra FSW-01 đến FSW-07 (Đối chiếu bản vá hiện có)

### FSW-01: Super Admin Privilege Escalation

| Trường | Nội dung |
|---|---|
| **ID** | FSW-01 |
| **Title** | Tự động cấp quyền `SUPER_ADMIN` dựa trên email chưa xác minh |
| **Severity** | **Critical** (CVSS tham khảo ~9.1 — chiếm toàn quyền quản trị nếu điều kiện môi trường thỏa mãn, hoặc vượt kiểm soát RBAC bằng email) |
| **Status** | **Confirmed** |
| **File** | `backend/app/modules/auth/service.py`, `backend/app/core/config.py`, `backend/app/core/dependencies.py`, `backend/app/modules/admin/service.py` |
| **Function** | `AuthService.register()`, `AuthService.authenticate()`, `_is_primary_super_admin()`, `get_current_staff()`, `get_current_admin()`, `get_current_super_admin()` |
| **Root Cause** | (1) `Settings.ADMIN_EMAIL` có giá trị mặc định hardcode trong `config.py:12`. (2) `AuthService.register()` tự động gán `UserRole.SUPER_ADMIN` nếu chuỗi đăng nhập trùng `ADMIN_EMAIL` mà không qua bước xác minh email. (3) `AuthService.authenticate()` tự động nâng quyền `student.role = UserRole.SUPER_ADMIN` nếu email trùng `ADMIN_EMAIL`. (4) Toàn bộ dependency kiểm tra quyền (`dependencies.py:54-93`) vẫn cấp quyền `SUPER_ADMIN` dựa trên so sánh email thay vì chỉ dựa vào cột `role` trong DB. |
| **Attack Scenario** | Trên môi trường mới triển khai (hoặc môi trường staging/preview dùng cấu hình mặc định) nơi tài khoản `ADMIN_EMAIL` chưa được tạo trước, bất kỳ người dùng bên ngoài nào biết địa chỉ email quản trị công khai trong source code đều có thể gọi `POST /api/v1/auth/register` với email đó và nhận ngay quyền `SUPER_ADMIN` mà không cần xác minh chủ sở hữu email. Ngoài ra, nếu tài khoản đó bị hạ quyền trong DB nhưng chưa đổi `ADMIN_EMAIL`, dependency vẫn tiếp tục cấp quyền `SUPER_ADMIN`. |
| **Impact** | Chiếm toàn quyền hệ thống: xem/xuất toàn bộ danh sách sinh viên, xóa tài khoản, đặt lại mật khẩu người dùng khác, chỉnh sửa học vụ, gửi broadcast toàn hệ thống. |
| **Recommendation** | 1. Tài khoản đăng ký qua `/auth/register` luôn cố định `UserRole.STUDENT`.<br>2. Xóa hoàn toàn logic tự nâng quyền bằng email trong `register()`, `authenticate()`, và `_is_primary_super_admin()` trong `dependencies.py` / `admin/service.py`.<br>3. Cấp `SUPER_ADMIN` đầu tiên bằng lệnh CLI/bootstrap riêng trên server (ví dụ script `bootstrap_admin.py` đọc biến môi trường chỉ dùng một lần).<br>4. Xóa email cá nhân mặc định khỏi `config.py`. |
| **Test Case** | `test_register_with_admin_email_stays_student`, `test_demoted_admin_email_cannot_access_super_admin_routes` trong `backend/app/tests/security/test_privilege_escalation.py`. |
| **Evidence** | `backend/app/core/config.py:12` (`ADMIN_EMAIL` mặc định); `backend/app/modules/auth/service.py:118-122` (`UserRole.SUPER_ADMIN if handle == settings.ADMIN_EMAIL.lower()`); `backend/app/modules/auth/service.py:240-241`; `backend/app/core/dependencies.py:54-93`. |

---

### FSW-02: System Message Spoofing

| Trường | Nội dung |
|---|---|
| **ID** | FSW-02 |
| **Title** | Client từng gửi được `message_type=SYSTEM` (đã chặn ở service, còn thừa field trong schema) |
| **Severity** | **Low** (trước `e3ce2f5` là Medium; hiện chỉ còn điểm hardening schema) |
| **Status** | **Fixed** (đã vá tại commit `e3ce2f5`, đề xuất dọn sạch schema) |
| **File** | `backend/app/modules/chat/service.py`, `backend/app/modules/chat/schemas.py`, `backend/app/modules/realtime/router.py` |
| **Function** | `ChatService.send_message_with_members()`, `MessageCreate`, `websocket_endpoint()` |
| **Root Cause** | Trước commit `e3ce2f5`, `ChatService.send_message_with_members()` chấp nhận `data.message_type == MessageType.SYSTEM`. Hiện tại service đã ép cứng `msg_type = MessageType.TEXT` cho cả REST (`POST /conversations/{id}/messages`) và WebSocket (`chat.message.send` gọi cùng hàm `send_message_with_members`). Tuy nhiên `MessageCreate` (`chat/schemas.py:12`) vẫn khai báo trường `message_type: MessageType = MessageType.TEXT`. |
| **Attack Scenario** | Không còn khai thác được để tạo `SYSTEM` message qua REST hay WebSocket. Tuy nhiên việc giữ trường `message_type` trên schema đầu vào dễ gây hiểu nhầm hoặc phát sinh hồi quy nếu code mới đọc lại trường này. |
| **Impact** | Không có tác động trực tiếp ở hiện tại. |
| **Recommendation** | Xóa trường `message_type` khỏi `MessageCreate` trong `chat/schemas.py` để hợp đồng API chỉ cho phép tin nhắn thường từ client, đồng thời bổ sung test hồi quy cho cả REST và WebSocket. |
| **Test Case** | `test_rest_cannot_spoof_system_message`, `test_ws_cannot_spoof_system_message`. |
| **Evidence** | `backend/app/modules/chat/service.py:150` (`msg_type = MessageType.TEXT`); `backend/app/modules/realtime/router.py:63-72` (gọi `ChatService.send_message_with_members`); `backend/app/modules/chat/schemas.py:12` (còn khai báo `message_type`). |

---

### FSW-03: Profile Privacy / Authorization Bypass

| Trường | Nội dung |
|---|---|
| **ID** | FSW-03 |
| **Title** | Bypass phân quyền & block policy qua `GET /api/v1/students/{student_id}` |
| **Severity** | **High** (trước bản vá `e3ce2f5`) |
| **Status** | **Fixed** (đã vá tại commit `e3ce2f5`) |
| **File** | `backend/app/modules/students/router.py`, `backend/app/modules/students/service.py` |
| **Function** | `get_student_profile()`, `StudentService.get_public_profile()` |
| **Root Cause** | Trước commit `e3ce2f5`, `GET /api/v1/students/{student_id}` gọi trực tiếp `svc.get_profile(student_id)` mà không kiểm tra chủ sở hữu, trạng thái tài khoản, `StudentBlock`, hay cùng campus. |
| **Attack Scenario** | Đã được chặn: hiện tại `get_student_profile()` kiểm tra `current.id != student_id and not is_admin` trước khi truy vấn DB (trả `403`, không lộ sự tồn tại UUID), và `get_public_profile()` kiểm tra `AccountStatus.ACTIVE`, `StudentBlock` hai chiều và cùng `campus_id` (trả `404` thống nhất). |
| **Impact** | Đã được giảm thiểu hoàn toàn; không lộ email/MSSV hay cờ cài đặt riêng tư của sinh viên khác. |
| **Recommendation** | Cân nhắc gỡ bỏ hẳn endpoint `GET /api/v1/students/{student_id}` nếu không dùng (vì đã có `/students/me` và `/students/{id}/public-profile`), và bổ sung test truy cập chéo (tài khoản bị block, khác campus, tài khoản `CLOSED`). |
| **Test Case** | `test_other_student_cannot_access_internal_profile`, `test_blocked_user_gets_404_on_public_profile`, `test_cross_campus_user_gets_404_on_public_profile`. |
| **Evidence** | `backend/app/modules/students/router.py:218-237`; `backend/app/modules/students/service.py:656-702`. |

---

### FSW-04: JWT Secret Configuration

| Trường | Nội dung |
|---|---|
| **ID** | FSW-04 |
| **Title** | Cấu hình `SECRET_KEY` mặc định và quy trình xoay vòng khóa |
| **Severity** | **High** (trước `e3ce2f5`) → **Low / Informational** (sau `e3ce2f5`) |
| **Status** | **Fixed** (đã thêm startup guard tại commit `e3ce2f5`; cần xác nhận môi trường Preview/Prod) |
| **File** | `backend/app/core/config.py`, `.env.example`, `docker-compose.yml` |
| **Function** | `Settings.validate_production_secrets()` |
| **Root Cause** | Trước commit `e3ce2f5`, backend có thể khởi chạy production với `SECRET_KEY` mặc định. Hiện tại `validate_production_secrets()` chặn khởi động nếu `ENVIRONMENT not in ("development", "test", "testing")` và `SECRET_KEY` vẫn là giá trị mặc định hoặc ngắn hơn 32 ký tự. |
| **Attack Scenario** | Nếu môi trường staging/preview không đặt biến `ENVIRONMENT` (nên mặc định là `"development"`), backend vẫn sẽ chạy với khóa mặc định và `Secure=False` cho cookie. |
| **Impact** | Môi trường preview có thể vô tình chạy ở chế độ dev nếu thiếu cấu hình `ENVIRONMENT`. |
| **Recommendation** | 1. Đặt `ENVIRONMENT=production` (hoặc `preview`) cùng `SECRET_KEY` riêng (≥ 32 byte ngẫu nhiên) trên cả Vercel Production và Preview.<br>2. Xây dựng tài liệu quy trình rotate `SECRET_KEY` định kỳ và thu hồi phiên cũ. |
| **Test Case** | `test_production_startup_rejects_default_or_short_secret_key`. |
| **Evidence** | `backend/app/core/config.py:36-43`; `.env.example:7` (placeholder rõ ràng, không chứa secret thật). |

---

### FSW-05: Distributed Rate Limiting

| Trường | Nội dung |
|---|---|
| **ID** | FSW-05 |
| **Title** | Rate limiter lưu trong RAM, không đồng bộ đa instance và thiếu bao phủ endpoint nhạy cảm |
| **Severity** | **Medium** (cần điều kiện triển khai serverless/multi-worker hoặc brute-force phân tán) |
| **Status** | **Confirmed** |
| **File** | `backend/app/core/rate_limit.py`, `backend/app/modules/auth/router.py`, `backend/app/modules/notifications/router.py`, `backend/app/modules/reports/router.py` |
| **Function** | `check_rate_limit()`, `login()`, `register()`, `restore_account()`, `refresh()`, `enable_2fa()`, `disable_2fa()`, `test_out_of_app_dispatch()` |
| **Root Cause** | 1. `_BUCKETS` là `dict[str, deque[float]]` lưu hoàn toàn trong RAM của từng process (`rate_limit.py:8`), tự mất khi restart hoặc cold-start trên Vercel Serverless (`vercel.json`) và không chia sẻ giữa các worker/instance.<br>2. Key rate-limit dùng `request.client.host`, sau reverse proxy có thể là IP proxy dùng chung (nguy cơ chặn nhầm toàn bộ sinh viên hoặc bypass nếu không trích đúng IP tin cậy).<br>3. Các endpoint nhạy cảm như `/auth/refresh`, `/auth/2fa/enable`, `/auth/2fa/disable`, `/notifications/test-dispatch`, `/reports` chưa có rate-limit. |
| **Attack Scenario** | Trên Vercel Serverless, mỗi invocation có thể rơi vào instance khác nhau nên giới hạn 10 lần/phút của `/auth/login` hoặc `/auth/register` không hiệu lực xuyên instance; kẻ tấn công có thể thử nhiều mã OTP 6 chữ số trên `/auth/2fa/enable` hoặc spam email qua `/notifications/test-dispatch`. |
| **Impact** | Tạo tài khoản hàng loạt, spam email/thông báo, tăng nguy cơ dò mã 2FA khi phiên bị chiếm dụng. |
| **Recommendation** | 1. Chuyển sang Redis sliding-window/fixed-window rate limiter (tận dụng `settings.REDIS_URL` đã có sẵn trong `config.py`), với cơ chế fail-closed (hoặc fallback giới hạn chặt hơn) cho endpoint auth/2FA.<br>2. Bổ sung rate-limit theo `student_id` cho `/2fa/enable`, `/2fa/disable`, `/notifications/test-dispatch`, `/reports`, và theo IP/session cho `/auth/refresh`.<br>3. Trích xuất IP khách an toàn từ header proxy tin cậy (`x-vercel-forwarded-for` / `x-real-ip` chỉ khi chạy sau proxy tin cậy). |
| **Test Case** | `test_2fa_endpoints_rate_limited`, `test_test_dispatch_rate_limited`, `test_rate_limiter_uses_redis_when_configured`. |
| **Evidence** | `backend/app/core/rate_limit.py:7-29`; `backend/app/modules/auth/router.py:299-355` (không gọi `check_rate_limit`); `backend/app/modules/notifications/router.py:121-132`. |

---

### FSW-06: Access Token Exposure

| Trường | Nội dung |
|---|---|
| **ID** | FSW-06 |
| **Title** | Trả `access_token` trong JSON body song song với HttpOnly Cookie |
| **Severity** | **Medium** (trước `e3ce2f5`) |
| **Status** | **Fixed** (đã vá tại commit `e3ce2f5`) |
| **File** | `backend/app/modules/auth/router.py`, `backend/app/modules/auth/schemas.py`, `frontend/src/lib/api.ts`, `frontend/src/lib/app-state.tsx` |
| **Function** | `TokenResponse`, `login()`, `restore_account()`, `refresh()`, `apiFetch()` |
| **Root Cause** | Trước commit `e3ce2f5`, `/auth/login`, `/auth/restore-account`, `/auth/refresh` trả raw `access_token` trong JSON body. Hiện tại trường `access_token` đã bị xóa khỏi `TokenResponse`; frontend chỉ dùng HttpOnly Cookie (`credentials: "include"`) và không lưu token trong `localStorage`/`sessionStorage` (chỉ lưu UI state/theme/locale). |
| **Attack Scenario** | Không còn rò rỉ access token qua JSON response hay Web Storage. Cookie đặt `HttpOnly=True`, `SameSite=Lax`, `Secure=(ENVIRONMENT != "development")`. |
| **Impact** | Đã được khắc phục. Lưu ý bổ sung về CSRF phòng thủ sâu được ghi nhận ở **FSW-12**. |
| **Recommendation** | Giữ nguyên mô hình cookie-only và bổ sung kiểm thử xác nhận response của `/login`, `/refresh`, `/restore-account` không chứa khóa `access_token`. |
| **Test Case** | `test_auth_responses_do_not_expose_access_token_in_body`. |
| **Evidence** | `backend/app/modules/auth/schemas.py:133-136`; `backend/app/modules/auth/router.py:61-80, 138-142`; `frontend/src/lib/api.ts:80-87`. |

---

### FSW-07: WebSocket Session Revocation & Hardening

| Trường | Nội dung |
|---|---|
| **ID** | FSW-07 |
| **Title** | Kết nối WebSocket đang mở không bị ngắt khi thu hồi phiên; `ws_ticket` dùng nhiều lần; chấp nhận `access_token` qua query param |
| **Severity** | **High** (phiên đã logout/bị khóa vẫn tiếp tục đọc/gửi tin nhắn realtime trên socket cũ) |
| **Status** | **Confirmed** (một phần đã sửa ở `e3ce2f5` cho kết nối mới, nhưng còn 5 lỗ hổng chưa xử lý) |
| **File** | `backend/app/modules/realtime/router.py`, `backend/app/modules/realtime/hub.py`, `backend/app/core/security.py`, `backend/app/modules/auth/service.py`, `backend/app/modules/admin/service.py` |
| **Function** | `websocket_endpoint()`, `_auth_ws_sync()`, `RealtimeHub`, `AuthService.revoke_all_tokens()` |
| **Root Cause** | Commit `e3ce2f5` đã bổ sung kiểm tra `tv` (`token_version`) khi handshake WS mới. Tuy nhiên vẫn còn 5 vấn đề:<br>1. **Không ngắt socket đang mở:** `RealtimeHub` không có hàm đóng kết nối của user khi logout, đổi mật khẩu, tự xóa tài khoản hoặc bị Admin khóa (`SUSPENDED`/`CLOSED`). Một socket mở trước khi thu hồi phiên vẫn tiếp tục nhận và gửi `chat.message.send` vô thời hạn.<br>2. **Chấp nhận `access_token` qua query string:** `router.py:87` lấy `websocket.query_params.get("token")` và `_auth_ws_sync()` cho phép cả `"access"` lẫn `"ws_ticket"`, khiến access token dài hạn (30 phút) có thể bị truyền qua URL và ghi vào access log.<br>3. **`ws_ticket` không dùng một lần:** không có `jti` tiêu thụ một lần (single-use), có thể tái sử dụng nhiều lần trong 60 giây.<br>4. **Không giới hạn số kết nối/user và không rate-limit `chat.typing` / kích thước frame:** dễ bị lạm dụng tài nguyên hoặc spam sự kiện typing.<br>5. **`member_cache` không kiểm tra `StudentBlock`:** sau khi bị chặn, sự kiện `chat.typing` vẫn phát tới đối phương trên kết nối đang mở. |
| **Attack Scenario** | Sinh viên bị lộ phiên hoặc bị Admin khóa tài khoản (`SUSPENDED`), nhưng trình duyệt kẻ tấn công đã mở sẵn WebSocket trước đó. Kẻ tấn công vẫn tiếp tục nhận tin nhắn mới và gửi tin nhắn qua socket đang mở mà không bị kiểm tra lại trạng thái `ACTIVE` hay `token_version`. |
| **Impact** | Bỏ qua cơ chế thu hồi phiên và khóa tài khoản trên kênh realtime; nguy cơ rò rỉ token qua URL log; nguy cơ DoS WebSocket. |
| **Recommendation** | 1. Thêm `RealtimeHub.disconnect_user(student_id)` (có fan-out qua Redis nếu dùng nhiều instance) và gọi mỗi khi `revoke_all_tokens()`, đổi mật khẩu, xóa tài khoản hoặc Admin khóa tài khoản.<br>2. Khi lấy token từ query param, chỉ chấp nhận `type == "ws_ticket"` (chỉ cho phép `access` từ HttpOnly Cookie).<br>3. Gắn `jti` vào `ws_ticket` và đánh dấu đã sử dụng (single-use) trong Redis/store.<br>4. Giới hạn số kết nối đồng thời mỗi user (ví dụ tối đa 5 socket), giới hạn kích thước payload WS (ví dụ 8 KB) và rate-limit `chat.typing`.<br>5. Kiểm tra `Student.status == ACTIVE` và `StudentBlock` định kỳ hoặc trước khi xử lý message/typing. |
| **Test Case** | `test_ws_rejects_access_token_in_query_param`, `test_ws_ticket_is_single_use`, `test_ws_active_connection_closed_on_logout_or_suspend`. |
| **Evidence** | `backend/app/modules/realtime/router.py:19-38, 85-138`; `backend/app/modules/realtime/hub.py:74-97` (không có cơ chế force-close theo `student_id`). |

---

## 4. Kiểm tra mở rộng (Nhóm A – G)

### Phát hiện mới (FSW-08 đến FSW-14)

#### FSW-08: Cấu hình Dockerfile Production chạy quyền `root` và bật `--reload`

| Trường | Nội dung |
|---|---|
| **ID** | FSW-08 |
| **Title** | `backend/Dockerfile` chạy tiến trình bằng `root` và bật `uvicorn --reload` |
| **Severity** | **Medium** |
| **Status** | **Confirmed** |
| **File** | `backend/Dockerfile` |
| **Function** | Container entrypoint (`CMD`) |
| **Root Cause** | `backend/Dockerfile:12` dùng `CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload"]` và không thiết lập `USER` non-root. |
| **Attack Scenario** | Nếu triển khai container từ Dockerfile này lên production, file watcher `--reload` tiêu tốn tài nguyên/rò rỉ bộ nhớ và nếu có lỗ hổng RCE/file-write trong container, kẻ tấn công có ngay quyền `root` trong container. |
| **Impact** | Mở rộng phạm vi thiệt hại khi container bị xâm nhập; giảm độ ổn định dịch vụ. |
| **Recommendation** | Tách `Dockerfile` production (bỏ `--reload`, tạo user `appuser` non-root, dùng `--workers` phù hợp) và chỉ override `--reload` trong `docker-compose.yml` cho môi trường dev. |
| **Test Case** | Kiểm tra CI/CD (Hadolint/Trivy) xác nhận container không chạy bằng `root` và không có `--reload`. |
| **Evidence** | `backend/Dockerfile:1-12`. |

---

#### FSW-09: Lưu `totp_secret` dạng plaintext và thiếu chống replay / brute-force 2FA

| Trường | Nội dung |
|---|---|
| **ID** | FSW-09 |
| **Title** | Lưu trữ `totp_secret` không mã hóa trong DB, thiếu chống replay TOTP và rate-limit 2FA |
| **Severity** | **Medium** |
| **Status** | **Confirmed** |
| **File** | `backend/app/database/models/identity.py`, `backend/app/core/totp.py`, `backend/app/modules/auth/router.py` |
| **Function** | `Student.totp_secret`, `verify_totp()`, `enable_2fa()`, `disable_2fa()` |
| **Root Cause** | 1. `totp_secret` được lưu trực tiếp dạng Base32 plaintext trong bảng `students` (`identity.py:36`).<br>2. `verify_totp()` (`totp.py:46-54`) chấp nhận `window=1` (cửa sổ 90 giây) và không lưu `last_totp_step` để chặn sử dụng lại cùng một mã 6 chữ số.<br>3. `/auth/2fa/enable` và `/auth/2fa/disable` không có rate-limit riêng. |
| **Attack Scenario** | Nếu bản sao lưu DB hoặc quyền đọc DB bị rò rỉ, kẻ tấn công có thể tạo mã 2FA hợp lệ cho mọi tài khoản đã bật 2FA. Trong cửa sổ 90 giây, mã OTP vừa dùng có thể bị phát lại (replay). |
| **Impact** | Giảm hiệu lực bảo vệ của xác thực 2 yếu tố (2FA). |
| **Recommendation** | 1. Mã hóa `totp_secret` ở tầng ứng dụng (Fernet/AES-GCM dùng key riêng từ biến môi trường) trước khi lưu DB.<br>2. Lưu `last_totp_counter` trên `Student` để từ chối replay cùng step.<br>3. Gắn rate-limit (ví dụ 5 lần/5 phút) cho `/2fa/enable` và `/2fa/disable`. |
| **Test Case** | `test_totp_code_cannot_be_replayed_within_same_window`, `test_totp_secret_encrypted_at_rest`. |
| **Evidence** | `backend/app/database/models/identity.py:36`; `backend/app/core/totp.py:46-54`; `backend/app/modules/auth/router.py:299-355`. |

---

#### FSW-10: Thiếu giới hạn kích thước file `.xlsx` (Zip Bomb) & trường `note` không giới hạn độ dài

| Trường | Nội dung |
|---|---|
| **ID** | FSW-10 |
| **Title** | Import TKB `.xlsx` không giới hạn kích thước giải nén và `note` không có `max_length` |
| **Severity** | **Medium** |
| **Status** | **Confirmed** |
| **File** | `backend/app/modules/admin/operations_p2.py`, `backend/app/modules/class_swap/schemas.py` |
| **Function** | `_parse_xlsx_rows()`, `import_timetable_rows()`, `CreateRequestSchema`, `UpdateRequestSchema` |
| **Root Cause** | 1. `import_timetable_rows()` giải mã `content_base64` và gọi `zf.read(...)` + `ET.fromstring(...)` mà không giới hạn kích thước base64, kích thước giải nén từng entry trong file zip hay tổng số dòng.<br>2. `CreateRequestSchema.note` và `UpdateRequestSchema.note` (`class_swap/schemas.py:28, 57`) không có `max_length`, cho phép sinh viên gửi chuỗi rất lớn vào DB và trả về trên Discover. |
| **Attack Scenario** | Một tài khoản gửi `note` dài hàng MB làm phình DB và gây chậm trang Discover; hoặc file `.xlsx` nén độc hại (zip bomb) khi import TKB gây cạn kiệt RAM trên worker backend. |
| **Impact** | Từ chối dịch vụ (DoS) tài nguyên bộ nhớ/DB. |
| **Recommendation** | 1. Giới hạn kích thước base64 đầu vào (ví dụ ≤ 5 MB), kiểm tra `zipinfo.file_size` trước khi `zf.read()` (ví dụ tổng giải nén ≤ 20 MB), và dùng `defusedxml` thay `xml.etree.ElementTree`.<br>2. Đặt `max_length=500` cho `note` trong `CreateRequestSchema` và `UpdateRequestSchema`. |
| **Test Case** | `test_create_request_rejects_oversized_note`, `test_import_timetable_rejects_oversized_xlsx_or_zip_bomb`. |
| **Evidence** | `backend/app/modules/admin/operations_p2.py:301-384`; `backend/app/modules/class_swap/schemas.py:28, 57`. |

---

#### FSW-11: Ghi đè `PushSubscription` chéo tài khoản & thiếu kiểm tra URL endpoint

| Trường | Nội dung |
|---|---|
| **ID** | FSW-11 |
| **Title** | `POST /notifications/push-subscriptions` cho phép ghi đè `student_id` theo `endpoint` và chưa validate host/scheme |
| **Severity** | **Medium** |
| **Status** | **Confirmed** |
| **File** | `backend/app/modules/notifications/router.py`, `backend/app/modules/notifications/schemas.py` |
| **Function** | `subscribe_push()` |
| **Root Cause** | Trong `notifications/router.py:84-103`, truy vấn tìm `PushSubscription` chỉ theo `endpoint` toàn cục; nếu tồn tại thì gán lại `existing.student_id = current_student.id`. Đồng thời `endpoint` chưa được kiểm tra scheme `https://` và chặn địa chỉ nội bộ (SSRF khi sau này bật Web Push HTTP thật). |
| **Attack Scenario** | Nếu biết endpoint của người dùng khác, tài khoản B có thể chiếm bản ghi đăng ký push; ngoài ra khi tích hợp gửi Web Push HTTP thật, một `endpoint` trỏ về mạng nội bộ (`169.254.169.254`, `localhost`) có thể gây SSRF. |
| **Impact** | Mất hoặc chiếm quyền nhận thông báo push; rủi ro SSRF tiềm ẩn khi kích hoạt Web Push thật. |
| **Recommendation** | 1. Validate `endpoint` phải bắt đầu bằng `https://` và thuộc danh sách domain Web Push hợp lệ (FCM, Mozilla Push, Apple/WNS) hoặc chặn IP private/link-local trước khi gửi HTTP.<br>2. Khi `endpoint` đã thuộc `student_id` khác, chỉ cho phép thay thế nếu có cơ chế xác thực trình duyệt hoặc tách ràng buộc `(student_id, endpoint)`. |
| **Test Case** | `test_push_subscription_rejects_non_https_or_private_endpoint`. |
| **Evidence** | `backend/app/modules/notifications/router.py:78-104`; `backend/app/modules/notifications/delivery.py:72-78` (hiện chỉ đếm `push_targets`, chưa thực hiện HTTP outbound nên chưa khai thác được SSRF ngay lập tức). |

---

#### FSW-12: Thiếu HSTS, còn `'unsafe-inline'` trong CSP và chưa có kiểm tra `Origin` bổ sung cho CSRF

| Trường | Nội dung |
|---|---|
| **ID** | FSW-12 |
| **Title** | Thiếu header `Strict-Transport-Security`, CSP còn `'unsafe-inline'` và thiếu kiểm tra `Origin` trên API ghi dữ liệu |
| **Severity** | **Low** |
| **Status** | **Confirmed** |
| **File** | `frontend/next.config.ts`, `backend/app/main.py` |
| **Function** | `securityHeaders`, `CORSMiddleware` |
| **Root Cause** | 1. `next.config.ts` (sau `e3ce2f5`) đã có CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, nhưng chưa có `Strict-Transport-Security` và `script-src` đang dùng `'unsafe-inline'` (phục vụ script bootstrap theme trong `layout.tsx`).<br>2. Cookie auth dựa vào `SameSite=Lax` + JSON `Content-Type` để chống CSRF (đủ chặn form CSRF cơ bản), chưa có lớp phòng thủ sâu kiểm tra header `Origin`/`Sec-Fetch-Site` ở backend cho các request `POST`/`PUT`/`PATCH`/`DELETE`. |
| **Attack Scenario** | Trên mạng không tin cậy, thiếu HSTS làm tăng nguy cơ downgrade kết nối lần đầu; nếu có lỗ hổng injection HTML trong tương lai, `'unsafe-inline'` làm giảm tác dụng của CSP. |
| **Impact** | Giảm độ sâu phòng thủ (Defense-in-Depth). |
| **Recommendation** | 1. Thêm `Strict-Transport-Security: max-age=31536000; includeSubDomains` cho môi trường production.<br>2. Cân nhắc chuyển sang CSP nonce hoặc hash SHA-256 cho `THEME_BOOTSTRAP_SCRIPT` để bỏ `'unsafe-inline'` khỏi `script-src`.<br>3. Thêm middleware nhẹ phía FastAPI kiểm tra `Origin` khớp `CORS_ORIGINS` đối với các request ghi dữ liệu dùng cookie. |
| **Test Case** | `test_state_changing_request_with_disallowed_origin_rejected`. |
| **Evidence** | `frontend/next.config.ts:9-29`; `backend/app/main.py:37-43`. |

---

#### FSW-13: Thư viện bảo mật Python đã ngừng bảo trì & `sw.js` chưa kiểm tra same-origin URL

| Trường | Nội dung |
|---|---|
| **ID** | FSW-13 |
| **Title** | Sử dụng `python-jose` / `passlib` ngừng bảo trì và `sw.js` điều hướng URL chưa kiểm tra origin |
| **Severity** | **Low** |
| **Status** | **Confirmed** |
| **File** | `backend/requirements.txt`, `frontend/public/sw.js` |
| **Function** | Dependency manifest; `notificationclick` listener |
| **Root Cause** | 1. `backend/requirements.txt:8-9` sử dụng `python-jose[cryptography]` (có lịch sử CVE và không còn duy trì tích cực) và `passlib[argon2]` (không cập nhật từ 2020).<br>2. `frontend/public/sw.js:38-49` truyền thẳng `event.notification.data.url` vào `client.navigate(targetUrl)` / `clients.openWindow(targetUrl)` mà không kiểm tra `targetUrl.startsWith("/")`. |
| **Attack Scenario** | Nếu payload push bị can thiệp hoặc cấu hình sai, Service Worker có thể mở URL ngoài domain; thư viện crypto không được bảo trì khó nhận bản vá bảo mật mới. |
| **Impact** | Rủi ro bảo trì dài hạn và nguy cơ phishing qua thông báo push. |
| **Recommendation** | 1. Lập kế hoạch chuyển `python-jose` → `PyJWT` và `passlib` → `argon2-cffi` trực tiếp.<br>2. Trong `sw.js`, chuẩn hóa `targetUrl` chỉ chấp nhận đường dẫn tương đối bắt đầu bằng `/` (không phải `//`). |
| **Test Case** | Kiểm tra `sw.js` từ chối URL ngoài origin và fallback về `/notifications`. |
| **Evidence** | `backend/requirements.txt:8-9`; `frontend/public/sw.js:36-52`. |

---

#### FSW-14: Mô hình định danh không xác minh email trường & tín hiệu User Enumeration

| Trường | Nội dung |
|---|---|
| **ID** | FSW-14 |
| **Title** | Không ràng buộc xác minh email `@fpt.edu.vn` và có tín hiệu phân biệt tài khoản tồn tại |
| **Severity** | **Informational** (thiết kế sản phẩm có chủ đích theo commit `03a6a4b`) |
| **Status** | **Confirmed** |
| **File** | `backend/app/modules/auth/schemas.py`, `backend/app/modules/auth/service.py` |
| **Function** | `RegisterRequest`, `AuthService.register()`, `AuthService.authenticate()` |
| **Root Cause** | 1. Hệ thống cho phép đăng ký tự do bằng username bất kỳ (`_HANDLE_RE`), không bắt buộc email `@fpt.edu.vn` hay bước xác minh email (chủ đích giảm thu thập PII theo commit `03a6a4b`).<br>2. Khi đăng ký trùng username trả `409`; khi đăng nhập sai 5 lần trả `429` khóa tài khoản (trong khi tài khoản không tồn tại luôn trả `401`), tạo tín hiệu dò tên đăng nhập. |
| **Attack Scenario** | Người ngoài trường có thể tạo nhiều tài khoản để xem bài đăng đổi lớp trên Discover của một campus hoặc đăng ký trùng tên hiển thị của sinh viên khác. |
| **Impact** | Nguy cơ spam/tài khoản ảo trong cộng đồng sinh viên; rò rỉ gián tiếp việc một username đã tồn tại. |
| **Recommendation** | Giữ thiết kế không lưu PII nếu đó là yêu cầu nghiệp vụ, nhưng nên cân nhắc thêm captcha/Turnstile hoặc giới hạn tạo tài khoản chặt theo Redis rate-limit, và dùng thông báo lỗi nhất quán ở bước login. |
| **Test Case** | Không bắt buộc chặn nếu giữ thiết kế username-only; theo dõi tỷ lệ đăng ký bất thường. |
| **Evidence** | `backend/app/modules/auth/schemas.py:9-44`; `backend/app/modules/auth/service.py:162-217`; commit `03a6a4b`. |

---

### Đánh giá các nhóm kiểm tra mở rộng còn lại (Not Vulnerable / Potential)

| Nhóm | Hạng mục kiểm tra | Trạng thái | Bằng chứng xác minh |
|---|---|---|---|
| **A. Access Control** | Swap Requests (`GET/PUT/DELETE /class-swap/requests/{id}`), Matches (`/matches/{id}/*`), Conversations (`/conversations/{id}/*`), Notifications (`/notifications/{id}`), Reports (`/reports`) | **Not Vulnerable** | Đều kiểm tra chủ sở hữu/thành viên (`ClassSwapService.get_owned`, `MatchingService.get_match`, `ChatService._assert_member`, `NotificationService.mark_read/delete`, `ReportService.create_report`). |
| **A. Access Control** | Admin `bulk_update_user_status` | **Fixed** | Đã sửa tại commit `e3ce2f5`: chỉ `SUPER_ADMIN` mới đổi được trạng thái `ADMIN`/`SUPER_ADMIN`. |
| **B. Chat & Realtime** | Giả mạo `sender_id` hoặc gửi `attachment_url` tùy ý | **Not Vulnerable** | `sender_id` lấy từ `current_student.id` đã xác thực; `ChatService.send_message_with_members()` luôn ghi `attachment_url=None` (`chat/service.py:160`). |
| **C. Injection** | SQL Injection | **Not Vulnerable** | Quét toàn bộ `backend/app` không phát hiện raw SQL (`.execute()`, `text()`, f-string query); toàn bộ dùng SQLAlchemy ORM có tham số hóa. |
| **C. Injection** | Stored/Reflected XSS trên Frontend | **Not Vulnerable** (mức cơ bản) | React JSX tự escape toàn bộ text; chỉ có 1 `dangerouslySetInnerHTML` là script tĩnh `THEME_BOOTSTRAP_SCRIPT` (`frontend/src/app/layout.tsx:76-90`); `avatar_url` đã validate scheme từ commit `e3ce2f5`. |
| **C. Injection** | CSV Formula Injection trong Admin Export | **Not Vulnerable** | `export_admin_csv()` trong `operations_p2.py` có hàm `_csv_safe()` xử lý giá trị ô CSV. |
| **D. CORS** | CORS Wildcard với Credentials | **Not Vulnerable** | `main.py:39-40` dùng danh sách tường minh `settings.CORS_ORIGINS` (mặc định `["http://localhost:3000"]`), không dùng `"*"`. |
| **E. Database** | Password Hashing & Refresh Token Rotation | **Not Vulnerable** | Dùng `argon2` ưu tiên + `bcrypt` (`security.py:9`); Refresh Token lưu theo `token_jti` (không lưu JWT thô), có rotation và reuse detection thu hồi toàn bộ phiên (`auth/service.py:256-312`). |
| **E. Database** | DB Least Privilege & SSL | **Potential** | `.env.example` dùng `?sslmode=require`, nhưng cấu hình thực tế của DB user/role và SSL trên Supabase Production nằm ngoài source code local — cần xác minh trực tiếp trên Supabase Dashboard. |
| **G. Business Logic** | Mass Assignment trên `UpdateRequestSchema` / `ProfileUpdateRequest` | **Not Vulnerable** | Schema chỉ khai báo các trường cho phép (`note`, `expires_at`, `status` với `_ALLOWED_TRANSITIONS`); không nhận `role`, `status` tài khoản hay `student_id`. |
| **G. Business Logic** | Open Redirect sau Login | **Not Vulnerable** | `frontend/src/app/login/page.tsx:49, 87` luôn điều hướng cố định `router.push("/dashboard")`, không đọc redirect URL từ query string. |
| **G. Business Logic** | Race condition tạo Match trùng lặp | **Not Vulnerable** | `MatchingService._try_create_match()` dùng savepoint `db.begin_nested()` bắt `IntegrityError` (`matching/service.py:488-492`). |

---

## 5. Kết quả công cụ quét Read-Only

| Công cụ | Trạng thái trên máy local | Kết quả |
|---|---|---|
| `npm audit --omit=dev` (tại `frontend/`) | Đã chạy | **`found 0 vulnerabilities`** |
| `bandit` | Không cài sẵn (`NOT_FOUND`) | Chưa chạy (không tự ý cài thêm gói theo quy định) |
| `semgrep` | Không cài sẵn (`NOT_FOUND`) | Chưa chạy |
| `pip-audit` | Không cài sẵn (`NOT_FOUND`) | Chưa chạy (đã rà soát thủ công `backend/requirements.txt` → ghi nhận tại FSW-13) |
| `gitleaks` | Không cài sẵn (`NOT_FOUND`) | Chưa chạy |

---

## 6. Tổng hợp theo trạng thái & lộ trình bản vá đề xuất

### 6.1. Danh sách lỗi đã xác nhận (Confirmed — cần sửa)
1. **FSW-01 (Critical):** Xóa cơ chế tự cấp `SUPER_ADMIN` theo `ADMIN_EMAIL` trong đăng ký, đăng nhập và dependencies.
2. **FSW-07 (High):** Ngắt kết nối WebSocket đang mở khi thu hồi phiên/khóa tài khoản; chặn `access_token` qua query string; `ws_ticket` dùng một lần; giới hạn kết nối/payload/typing và kiểm tra `StudentBlock`.
3. **FSW-05 (Medium):** Chuyển rate-limiter sang Redis (khi có `REDIS_URL`), bổ sung rate-limit cho 2FA, `/auth/refresh`, `/notifications/test-dispatch`, `/reports`.
4. **FSW-08 (Medium):** Tách cấu hình `backend/Dockerfile` production không dùng `--reload` và chạy non-root `USER`.
5. **FSW-09 (Medium):** Mã hóa `totp_secret` tại DB và chống replay TOTP theo counter.
6. **FSW-10 (Medium):** Giới hạn dung lượng/giải nén `.xlsx` + dùng `defusedxml`; đặt `max_length` cho `note`.
7. **FSW-11 (Medium):** Chặn ghi đè `PushSubscription` chéo tài khoản và validate URL `endpoint`.
8. **FSW-12 (Low):** Thêm HSTS, siết CSP `script-src`, thêm kiểm tra `Origin` cho cookie mutations.
9. **FSW-13 (Low):** Chuyển đổi `python-jose` → `PyJWT`, `passlib` → `argon2-cffi`; kiểm tra same-origin trong `sw.js`.
10. **FSW-14 (Informational):** Ghi nhận thiết kế username-only và cân nhắc giảm tín hiệu user enumeration.

### 6.2. Lỗi đã được sửa trong commit gần nhất (`e3ce2f5`)
- **FSW-02:** Đã chặn tạo `SYSTEM` message từ client (cần xóa thêm field thừa trong `MessageCreate`).
- **FSW-03:** Đã khóa `GET /api/v1/students/{student_id}` và thêm kiểm tra campus/block ở `/public-profile`.
- **FSW-04:** Đã thêm startup validation bắt buộc `SECRET_KEY` mạnh ngoài môi trường development/test.
- **FSW-06:** Đã bỏ `access_token` khỏi JSON body của `TokenResponse`.

### 6.3. Mục cần thêm thông tin để xác minh (Potential)
- Quyền hạn DB role (least privilege) và chính sách `sslmode=require` thực tế trên Supabase Production.
- Giá trị thực tế của `SECRET_KEY` (độ dài ≥ 32 ký tự) và `ENVIRONMENT` trên Vercel Production & Preview.

### 6.4. Danh sách file dự kiến thay đổi khi triển khai bản vá
- **Ưu tiên 1 (Critical/High):** `backend/app/core/config.py`, `backend/app/core/dependencies.py`, `backend/app/modules/auth/service.py`, `backend/app/modules/admin/service.py`, `backend/app/modules/realtime/hub.py`, `backend/app/modules/realtime/router.py`, `backend/app/core/security.py`, `backend/app/modules/auth/router.py`.
- **Ưu tiên 2 (Medium):** `backend/app/core/rate_limit.py`, `backend/Dockerfile`, `backend/app/core/totp.py`, `backend/app/database/models/identity.py`, `backend/app/modules/admin/operations_p2.py`, `backend/app/modules/class_swap/schemas.py`, `backend/app/modules/notifications/router.py`, `backend/app/modules/notifications/schemas.py`.
- **Ưu tiên 3 (Low/Hardening):** `backend/app/modules/chat/schemas.py`, `frontend/next.config.ts`, `frontend/public/sw.js`, `backend/requirements.txt`.

### 6.5. Danh sách việc cần làm trước khi triển khai Production
- [ ] Triển khai bản vá **FSW-01** và **FSW-07** (ưu tiên cao nhất).
- [ ] Xác nhận trên Vercel Production: `ENVIRONMENT=production`, `SECRET_KEY` ngẫu nhiên ≥ 32 ký tự, `CORS_ORIGINS` đúng domain production.
- [ ] Cấu hình Redis (`REDIS_URL`) cho rate-limiting phân tán và đồng bộ ngắt WebSocket đa instance (FSW-05, FSW-07).
- [ ] Bổ sung bộ kiểm thử bảo mật tại `backend/app/tests/security/` và chạy toàn bộ test suite trước khi merge `develop` → `main`.
- [ ] Xác minh DB user trên Supabase dùng kết nối SSL bắt buộc và không dùng quyền thừa.

---

## 7. Phạm vi review

### 7.1. Danh sách file đã đọc trực tiếp
- **Backend Core & Entry:** `backend/app/main.py`, `backend/app/core/config.py`, `backend/app/core/security.py`, `backend/app/core/dependencies.py`, `backend/app/core/rate_limit.py`, `backend/app/core/totp.py`, `backend/app/database/session.py`, `backend/app/database/models/identity.py`.
- **Backend Modules:**
  - `auth/router.py`, `auth/schemas.py`, `auth/service.py`
  - `students/router.py`, `students/schemas.py`, `students/service.py`
  - `class_swap/router.py`, `class_swap/schemas.py`, `class_swap/service.py`
  - `matching/router.py`, `matching/service.py`, `matching/cycles.py`
  - `chat/router.py`, `chat/schemas.py`, `chat/service.py`
  - `realtime/router.py`, `realtime/hub.py`
  - `notifications/router.py`, `notifications/service.py`, `notifications/delivery.py`
  - `reports/router.py`, `reports/service.py`
  - `academic/router.py`
  - `admin/router.py`, `admin/service.py`, `admin/operations_p2.py`
  - `views.py`
- **Frontend:** `frontend/next.config.ts`, `frontend/src/app/layout.tsx`, `frontend/src/app/login/page.tsx`, `frontend/src/app/api/[...path]/route.ts`, `frontend/src/lib/api.ts`, `frontend/src/lib/use-realtime-socket.ts`, `frontend/public/sw.js` (cùng quét toàn bộ `frontend/src` cho `dangerouslySetInnerHTML`, `localStorage`, `access_token`, `/students/`).
- **Cấu hình & Hạ tầng:** `.env.example`, `docker-compose.yml`, `vercel.json`, `backend/Dockerfile`, `backend/requirements.txt`.

### 7.2. Thành phần chưa đọc / ngoài phạm vi local
- `docs/security/SECURITY_REVIEW.md` (không tồn tại trong repository).
- `.env` / `backend/.env` (không đọc giá trị secret thật để đảm bảo không ghi lộ secret).
- Cấu hình thực tế trên Supabase Dashboard, Vercel Project Settings và các migration cũ trong `backend/alembic/versions/` (chỉ kiểm tra model ORM hiện hành).
- Công cụ quét Python (`bandit`, `pip-audit`, `semgrep`, `gitleaks`) không có sẵn trên môi trường local nên chưa chạy tự động.
