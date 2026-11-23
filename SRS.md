# SRS VINACON – Đặc tả yêu cầu phần mềm

## Lịch sử sửa đổi

| Phiên bản | Ngày | Người sửa | Nội dung thay đổi |
| --- | --- | --- | --- |
| 0.1 | 12/9/2026 | Nhóm phân tích yêu cầu | Tạo bản nháp đầy đủ các mục 1–5 để rà soát |
| 0.2 | 06/10/2026 | Nhóm phân tích yêu cầu | Rà soát nhất quán giữa các mục: chuyển quyền trên vướng mắc, kiểm bổ sung, ngoại lệ việc tiền nhiệm, tiến độ theo bước; cập nhật kênh, luồng dữ liệu, thực thể, bảng sự kiện và tiêu chí kiểm chứng; cho người xử lý tự đóng vướng mắc do chính mình ghi; chốt cách tính PPC; thêm kịch bản vòng đời ở mục 4; gộp yêu cầu phi chức năng vào mục 3.3, nhóm theo ISO/IEC 25010, còn NFR-01–NFR-18 |

## 1. Giới thiệu

### 1.1 Mục đích

Tài liệu đặc tả các yêu cầu phần mềm của Hệ thống quản lý công việc thi công và kiểm soát chất lượng tại công trường cho VINACON, gồm ứng dụng Web và ứng dụng Mobile. Tài liệu chuyển 17 yêu cầu nghiệp vụ BR-01–BR-17 và 20 quy tắc RL-01–RL-20 của BRD thành 53 yêu cầu chức năng và 18 yêu cầu phi chức năng, mỗi yêu cầu có cách kiểm chứng.

Người đọc: nhóm phát triển (thiết kế, lập trình), nhóm kiểm thử (dùng mục 4), ban chỉ huy công trường của VINACON với chỉ huy trưởng là đầu mối xác nhận yêu cầu, và bộ phận hành chính, CNTT vận hành hệ thống.

### 1.2 Phạm vi

Hệ thống quản lý vòng đời của Công việc thi công do các Tổ của VINACON thực hiện, từ lập, giao Tổ đến tự kiểm chất lượng và Hoàn tất, cùng báo cáo và truy vết. Mục tiêu và lợi ích của hệ thống theo các mục tiêu MT-01–MT-17 và phần lợi ích của BRD.

| Trong phạm vi | Ngoài phạm vi |
| --- | --- |
| Tài khoản, vai trò và phân quyền theo dự án | Nghiệm thu với tư vấn giám sát hoặc chủ đầu tư; nghiệm thu giai đoạn, hoàn thành; bàn giao; bảo hành |
| Tổ thi công và thành viên ở cấp công ty | Thí nghiệm vật liệu, quản lý mẫu thí nghiệm |
| Thiết lập dự án: hạng mục, khu vực, thành viên ban chỉ huy, chọn Tổ vào dự án | Kho vật tư, mua sắm |
| Loại công việc, checklist điều kiện bắt đầu, mốc kiểm, tiêu chí kiểm | Quản lý bản vẽ, câu hỏi làm rõ thiết kế, biện pháp thi công |
| Lập Công việc có việc tiền nhiệm, giao cho Tổ; tiếp nhận; yêu cầu xem xét và đổi Tổ | Chấm công, lương; dự toán, thanh quyết toán, khối lượng thanh toán |
| Kiểm điều kiện bắt đầu, ngoại lệ có người duyệt; bắt đầu Công việc | Báo cáo tai nạn lao động; cấp giấy phép làm việc an toàn |
| Cập nhật tiến độ, nhật ký; báo Thi công xong | Lắp đặt cơ điện, phòng cháy chữa cháy của nhà thầu cơ điện; thủ tục phòng cháy, cấp điện, đấu nối hạ tầng khu công nghiệp |
| Vướng mắc: ghi nhận, xử lý theo cấp, theo dõi đến khi đóng | Công việc nội bộ của thầu phụ kết cấu thép và nhà thầu cơ điện |
| Theo dõi và điều chỉnh: đổi lịch, hạn, nội dung; tạm dừng, hủy, mở lại | Phân việc cho từng công nhân và tài khoản cho công nhân |
| Tự kiểm chất lượng của QC, khắc phục và kiểm lại; ảnh kiểm | Tích hợp phần mềm kế toán, nhân sự hoặc lập tiến độ khác |
| Báo cáo cấp tổ, xác nhận Hoàn tất; mở lại Công việc đã Hoàn tất |  |
| Báo cáo, thống kê, truy vết; thông báo; ghi nhận tại hiện trường khi tạm mất kết nối |  |

Các hạng mục xây dựng do VINACON tự thi công, như bể nước chữa cháy, vẫn thuộc phạm vi vì là Công việc của các Tổ.

### 1.3 Tổng quan sản phẩm

#### 1.3.1 Bối cảnh sản phẩm

Hệ thống là hệ thống mới, thay cho giao việc bằng lời và tin nhắn, nhóm chat công trường, phiếu tự kiểm bằng giấy và bảng tính đang dùng. Hệ thống gồm ứng dụng Web dùng tại văn phòng công ty và văn phòng công trường, ứng dụng Mobile dùng tại hiện trường, chung một máy chủ; ngoài dịch vụ thông báo đẩy của điện thoại, hệ thống không kết nối hệ thống khác.

Tổ chức sử dụng có hai cấp. Ở cấp công ty, bộ phận hành chính, CNTT (Quản trị viên) quản lý tài khoản, danh sách Tổ dùng chung và cử Quản lý dự án cho từng dự án. Ở cấp dự án, ban chỉ huy gồm chỉ huy trưởng (Quản lý dự án), kỹ sư thi công (Điều phối viên) và kỹ sư QA/QC (QC) làm việc với các Tổ được điều đến công trường qua Tổ trưởng.

Mười lăm quy trình QT01–QT15 thay cho 11 quy trình hiện hành HT01–HT11 của Hồ sơ khảo sát. QT01–QT04 chuẩn bị dữ liệu nền; chuỗi chính của một Công việc là QT05 → QT06 → QT08 → QT09 → QT12 (vòng QT13 khi Không đạt) → QT14; QT07, QT10, QT11 chạy xen khi cần; QT15 đọc dữ liệu của mọi quy trình.

| Mã | Quy trình | Chủ trì | Thay cho | BR |
| --- | --- | --- | --- | --- |
| QT01 | Quản lý tài khoản và phân quyền | Quản trị viên | HT01 | BR-01 |
| QT02 | Quản lý nguồn lực và Tổ thi công | Quản trị viên | HT02 | BR-02 |
| QT03 | Thiết lập dự án | Quản lý dự án | HT01, HT03 | BR-03 |
| QT04 | Thiết lập danh mục chất lượng | QC đề xuất, Quản lý dự án ban hành | HT03, HT05 | BR-04 |
| QT05 | Lập và giao Công việc cho Tổ | Điều phối viên | HT04 | BR-05 |
| QT06 | Tiếp nhận Công việc | Tổ trưởng | HT04 | BR-06 |
| QT07 | Đổi Tổ | Điều phối viên | HT04, HT08 | BR-06 |
| QT08 | Kiểm tra điều kiện sẵn sàng và bắt đầu | Tổ trưởng; QC kiểm mốc; Quản lý dự án duyệt ngoại lệ | HT05 | BR-07 |
| QT09 | Thực hiện và cập nhật hiện trường | Tổ trưởng | HT06 | BR-08 |
| QT10 | Xử lý vướng mắc | Người ghi nhận; người xử lý theo cấp | HT07 | BR-09 |
| QT11 | Theo dõi tiến độ và điều chỉnh Công việc | Điều phối viên; Quản lý dự án quyết hủy | HT08 | BR-10 |
| QT12 | Kiểm tra chất lượng | QC | HT09 | BR-11 |
| QT13 | Khắc phục và kiểm tra lại | Tổ trưởng; QC | HT07, HT09 | BR-12 |
| QT14 | Báo cáo cấp tổ và xác nhận Hoàn tất | Tổ trưởng; Điều phối viên; Quản lý dự án mở lại | HT10 | BR-13 |
| QT15 | Báo cáo, thống kê và truy vết | Theo phạm vi từng vai trò | HT11 | BR-14, BR-15 |

Thông báo (BR-16), nhật ký truy vết và ghi nhận khi tạm mất kết nối (BR-17) là dịch vụ dùng chung cho mọi quy trình.

#### 1.3.2 Các chức năng chính

Hệ thống có 16 nhóm chức năng: 15 nhóm ứng với 15 quy trình QT01–QT15 và một nhóm dịch vụ dùng chung, tổng cộng 53 chức năng FR-01–FR-53. Sơ đồ phân rã chức năng (BFD) có gốc là hệ thống, mức 1 là 16 nhánh dưới đây, mức 2 là các chức năng FR.

| Nhánh | Nhóm chức năng | Chức năng (mức 2) |
| --- | --- | --- |
| QT01 | Quản lý tài khoản và phân quyền | FR-01 Đăng nhập, đăng xuất<br>FR-02 Quản lý tài khoản<br>FR-03 Đổi và đặt lại mật khẩu<br>FR-04 Kiểm tra quyền theo vai trò và dự án |
| QT02 | Quản lý nguồn lực và Tổ thi công | FR-05 Quản lý Tổ<br>FR-06 Quản lý thành viên Tổ<br>FR-07 Đổi Tổ trưởng<br>FR-08 Tra cứu Tổ |
| QT03 | Thiết lập dự án | FR-09 Quản lý dự án<br>FR-10 Quản lý hạng mục, khu vực<br>FR-11 Quản lý thành viên dự án và vai trò<br>FR-12 Chọn Tổ vào dự án, rút Tổ khỏi dự án |
| QT04 | Thiết lập danh mục chất lượng | FR-13 Quản lý Loại công việc<br>FR-14 Quản lý danh mục chất lượng<br>FR-15 Cấu hình ngưỡng |
| QT05 | Lập và giao Công việc cho Tổ | FR-16 Lập Công việc<br>FR-17 Khai báo việc tiền nhiệm<br>FR-18 Giao Công việc cho Tổ |
| QT06 | Tiếp nhận Công việc | FR-19 Tiếp nhận Công việc |
| QT07 | Đổi Tổ | FR-20 Gửi yêu cầu xem xét<br>FR-21 Xét yêu cầu xem xét, thu hồi và đổi Tổ |
| QT08 | Kiểm tra điều kiện sẵn sàng và bắt đầu | FR-22 Rà checklist điều kiện bắt đầu<br>FR-23 Yêu cầu kiểm mốc trước thi công<br>FR-24 Xin và duyệt ngoại lệ điều kiện bắt đầu<br>FR-25 Bắt đầu Công việc |
| QT09 | Thực hiện và cập nhật hiện trường | FR-26 Cập nhật tiến độ<br>FR-27 Ghi nhật ký<br>FR-28 Báo Thi công xong |
| QT10 | Xử lý vướng mắc | FR-29 Ghi nhận vướng mắc<br>FR-30 Phân cấp và tiếp nhận xử lý<br>FR-31 Cập nhật cách xử lý, đóng vướng mắc<br>FR-32 Nhắc và chuyển cấp vướng mắc quá hạn |
| QT11 | Theo dõi tiến độ và điều chỉnh Công việc | FR-33 Theo dõi tiến độ, cảnh báo sắp và quá hạn<br>FR-34 Đổi lịch, đổi hạn, đổi nội dung<br>FR-35 Tạm dừng, tiếp tục Công việc<br>FR-36 Hủy Công việc |
| QT12 | Kiểm tra chất lượng | FR-37 Hàng chờ kiểm<br>FR-38 Thực hiện kiểm |
| QT13 | Khắc phục và kiểm tra lại | FR-39 Khắc phục và kiểm lại<br>FR-40 Cảnh báo Không đạt lặp lại |
| QT14 | Báo cáo cấp tổ và xác nhận Hoàn tất | FR-41 Gửi báo cáo cấp tổ<br>FR-42 Xác nhận Hoàn tất hoặc yêu cầu xem lại<br>FR-43 Mở lại Công việc đã Hoàn tất |
| QT15 | Báo cáo, thống kê và truy vết | FR-44 Bảng tổng quan dự án<br>FR-45 Báo cáo tiến độ<br>FR-46 Báo cáo chất lượng<br>FR-47 Báo cáo vướng mắc<br>FR-48 Truy vết Công việc<br>FR-49 Xem lịch sử thay đổi<br>FR-50 Xuất báo cáo |
| Dùng chung | Dịch vụ dùng chung | FR-51 Thông báo<br>FR-52 Ghi nhật ký truy vết tự động<br>FR-53 Ghi nhận khi tạm mất kết nối và gửi lại |

#### 1.3.3 Đặc điểm người dùng

Năm vai trò dùng hệ thống; Công nhân không dùng, mọi thao tác thay mặt Tổ do Tổ trưởng thực hiện (RL-04, MT-17).

| Vai trò | Chức danh | Đặc điểm, môi trường làm việc |
| --- | --- | --- |
| Quản trị viên | Bộ phận hành chính, CNTT của công ty | Làm việc tại văn phòng bằng máy tính; cập nhật tài khoản, Tổ và thành viên Tổ theo danh sách Tổ trưởng báo (AS-08). |
| Quản lý dự án | Chỉ huy trưởng công trường | Dùng máy tính ở văn phòng công trường và điện thoại khi đi hiện trường; cần nắm tình hình trong ngày và duyệt nhanh ngoại lệ. |
| Điều phối viên | Kỹ sư thi công | Lập kế hoạch trên máy tính; đi hiện trường nhiều lượt mỗi ngày với điện thoại; phụ trách một số khu vực. |
| QC | Kỹ sư QA/QC của nhà thầu | Kiểm tại hiện trường bằng điện thoại hoặc máy tính bảng công ty cấp (AS-02), chụp ảnh; soạn danh mục trên máy tính. |
| Tổ trưởng | Tổ trưởng của Tổ thi công | Chỉ dùng điện thoại cá nhân, ngoài trời, có nơi sóng yếu cục bộ; quen ứng dụng nhắn tin, chấp nhận vài thao tác đơn giản (AS-05). |

Phân kênh Web và Mobile: việc tại bàn (thiết lập, lập kế hoạch, danh mục, báo cáo) trên Web; việc tại hiện trường (tiếp nhận, bắt đầu, cập nhật, kiểm, chụp ảnh, vướng mắc, xác nhận) trên Mobile. Hai kênh dùng chung quyền, chỉ khác chức năng được đưa ra; thông báo đẩy và ghi nhận khi mất kết nối chỉ có trên Mobile.

| Vai trò | Web | Mobile |
| --- | --- | --- |
| Mọi vai trò, trên kênh mình dùng | Đăng nhập, mật khẩu, thông báo trong ứng dụng (FR-01, FR-03, FR-51) | Đăng nhập, mật khẩu, thông báo đẩy và trong ứng dụng (FR-01, FR-03, FR-51) |
| Quản trị viên | Tài khoản; Tổ và thành viên Tổ; tạo dự án, chỉ định và thay Quản lý dự án; lịch sử thay đổi dữ liệu cấp công ty (FR-02, FR-05–FR-09, FR-11, FR-49) | Không dùng |
| Quản lý dự án | Thiết lập, kết thúc dự án; ban hành danh mục; cấu hình ngưỡng; duyệt ngoại lệ; xử lý vướng mắc; theo dõi; hủy, mở lại Công việc; báo cáo, truy vết, xuất (FR-08–FR-12, FR-14, FR-15, FR-24, FR-30, FR-31, FR-33, FR-36, FR-43–FR-50) | Xem tổng quan, theo dõi; duyệt ngoại lệ; xử lý vướng mắc (FR-24, FR-30, FR-31, FR-33, FR-44) |
| Điều phối viên | Lập Công việc, việc tiền nhiệm, nhân bản; giao, thu hồi, đổi Tổ; đổi lịch, hạn, nội dung; tạm dừng; nhật ký; vướng mắc; gửi báo cáo cấp tổ thay khi Tổ đã rút, xác nhận Hoàn tất; báo cáo, truy vết, xuất (FR-08, FR-16–FR-18, FR-21, FR-27, FR-29–FR-31, FR-33–FR-35, FR-41, FR-42, FR-44–FR-50) | Theo dõi trong ca; xét yêu cầu xem xét (giữ phân công); xin ngoại lệ; nhật ký; vướng mắc; tạm dừng, tiếp tục; gửi báo cáo cấp tổ thay khi Tổ đã rút, xác nhận Hoàn tất (FR-21, FR-24, FR-27, FR-29–FR-31, FR-33, FR-35, FR-41, FR-42, FR-44) |
| QC | Soạn Loại công việc, danh mục; hàng chờ; báo cáo chất lượng, truy vết, xuất (FR-13, FR-14, FR-37, FR-44, FR-46, FR-48, FR-50) | Hàng chờ; kiểm, chụp ảnh, kết luận; kiểm lại; ghi nhận và xác nhận đóng vướng mắc; tổng quan; ghi nhận khi mất kết nối (FR-29, FR-31, FR-37–FR-39, FR-44, FR-53) |
| Tổ trưởng | Không dùng | Tiếp nhận, yêu cầu xem xét; rà điều kiện, yêu cầu kiểm mốc, xin ngoại lệ, Bắt đầu; tiến độ, nhật ký; Thi công xong; báo đã khắc phục; vướng mắc (ghi nhận, xử lý cấp Trong Tổ, xác nhận đóng); báo cáo cấp tổ; truy vết Công việc của Tổ; ghi nhận khi mất kết nối; thành viên Tổ (FR-06, FR-19, FR-20, FR-22–FR-31, FR-39, FR-41, FR-48, FR-53) |

#### 1.3.4 Các giới hạn

- Đạt và Hoàn tất là kết quả tự kiểm nội bộ; biên bản nghiệm thu có chữ ký của tư vấn giám sát lập và ký ngoài hệ thống theo Luật Xây dựng số 135/2025/QH15 và Nghị định số 207/2026/NĐ-CP (CT-01).
- Dữ liệu cá nhân chỉ thu thập và dùng đúng mục đích quản lý công việc theo Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15 (CT-02).
- Giấy phép làm việc an toàn, huấn luyện và báo cáo tai nạn lao động thực hiện ngoài hệ thống theo Luật An toàn, vệ sinh lao động (CT-03).
- Chỉ bốn loại thao tác hiện trường ghi được khi mất kết nối (BR-17); các thao tác khác cần kết nối mạng.
- Công nhân không có tài khoản; hệ thống không ghi phân việc cho từng công nhân (RL-01, RL-04).
- Không tích hợp phần mềm khác của công ty.

### 1.4 Định nghĩa và từ viết tắt

Thuật ngữ nghiệp vụ giữ đúng như BRD; bảng dưới gồm các thuật ngữ chính và các thuật ngữ riêng của SRS.

| Thuật ngữ | Giải thích |
| --- | --- |
| Công việc | Một Loại công việc (công tác) tại một khu vực, trong một khoảng thời gian, do đúng một Tổ thực hiện; là đơn vị giao việc, theo dõi và kiểm tra chất lượng. |
| Loại công việc | Công tác theo nghề (cốt thép, cốp pha, đổ bê tông, xây, trát…); checklist, mốc kiểm và tiêu chí kiểm gắn theo Loại công việc. |
| Dự án, Hạng mục, Khu vực | Ba cấp tổ chức công trình; Khu vực là phần chia nhỏ của hạng mục để thi công cuốn chiếu. |
| Tổ, Tổ trưởng | Nhóm Công nhân cùng nghề lập ở cấp công ty, được chọn vào từng dự án; Tổ trưởng tiếp nhận Công việc và thao tác trên hệ thống thay cho Tổ. |
| Thành viên Tổ (đợt) | Một dòng ghi một lần tham gia Tổ của một người, có từ ngày và đến ngày; vào lại thì ghi dòng mới. |
| Trạng thái Công việc | Chưa phân tổ, Chờ Tổ trưởng tổ chức thực hiện, Đã tiếp nhận, Đang thực hiện, Thi công xong, Yêu cầu làm lại, Đạt, Đã báo cáo cấp tổ, Hoàn tất, Tạm dừng, Đã hủy (mục 3.6.1). |
| Việc tiền nhiệm | Công việc phải Hoàn tất trước khi một Công việc khác được bắt đầu. |
| Checklist điều kiện bắt đầu | Danh sách mục phải đạt trước khi bắt đầu, gồm sáu nhóm: mặt bằng, vật tư, nhân lực, việc tiền nhiệm, tài liệu, an toàn. |
| Mốc kiểm, điểm dừng | Thời điểm QC phải kiểm: trước thi công (điểm dừng nội bộ, chưa Đạt thì chưa được bắt đầu) hoặc sau khi Tổ báo Thi công xong. |
| Phiên bản danh mục | Một bản của bộ checklist, mốc kiểm và tiêu chí của một Loại công việc; Công việc giữ phiên bản hiệu lực lúc lập. |
| Lần kiểm | Bản ghi kết quả một lần QC kiểm một mốc; kết luận Đạt hoặc Không đạt; không sửa, không xóa. |
| Hàng chờ kiểm | Danh sách yêu cầu kiểm đang chờ QC của dự án. |
| Hạn, hạn hiệu lực | Hạn là ngày Công việc phải Thi công xong; hạn hiệu lực là hạn cộng số ngày Công việc ở Tạm dừng. |
| Yêu cầu xem xét | Đề nghị của Tổ trưởng khi Tổ không thể thực hiện Công việc; hệ thống không có thao tác từ chối việc. |
| Thu hồi | Đưa Công việc đang giao cho một Tổ về Chưa phân tổ để giao Tổ khác; lịch sử Tổ cũ được giữ. |
| Ngoại lệ điều kiện bắt đầu | Quyết định của Quản lý dự án cho phép bắt đầu khi một số điều kiện chưa đạt; không áp dụng cho mục an toàn bắt buộc và mốc kiểm. |
| Khu vực phụ trách | Các khu vực Điều phối viên được phân công lập, giao và điều chỉnh Công việc. |
| Vướng mắc | Trở ngại làm Công việc không thực hiện được hoặc bị chậm; trạng thái Mới, Đang xử lý, Đã xử lý, Đã đóng. |
| Thi công xong, Đạt, Đã báo cáo cấp tổ, Hoàn tất | Bốn mức xong theo đúng thứ tự: Tổ báo làm xong; QC kết luận Đạt; Tổ trưởng gửi báo cáo; Điều phối viên xác nhận. Không mức nào là nghiệm thu. |
| Tự kiểm, nghiệm thu | Tự kiểm là việc nhà thầu tự kiểm tra theo tiêu chí; nghiệm thu có biên bản ký với tư vấn giám sát và nằm ngoài hệ thống. |
| Thông báo đẩy | Thông báo hiện trên màn hình điện thoại kể cả khi ứng dụng đang đóng. |

| Từ viết tắt | Ý nghĩa |
| --- | --- |
| BRD, SRS | Tài liệu yêu cầu nghiệp vụ; đặc tả yêu cầu phần mềm |
| BFD, DFD, ERD | Sơ đồ phân rã chức năng; sơ đồ luồng dữ liệu; sơ đồ thực thể liên kết |
| QT01–QT15, DC | Mã quy trình của hệ thống; DC là nhóm dịch vụ dùng chung (thông báo, nhật ký truy vết, ghi nhận khi mất kết nối) |
| FR, NFR | Yêu cầu chức năng; yêu cầu phi chức năng |
| DATA, D1–D10 | Mã thực thể dữ liệu; mã kho dữ liệu trong DFD |
| TC | Test Case – mã kiểm chứng (tình huống kiểm thử) |
| AS, DP | Mã giả định; mã phụ thuộc |
| BR, RL, MT, CT | Mã yêu cầu nghiệp vụ, quy tắc nghiệp vụ, mục tiêu, ràng buộc (BRD) |
| KS, HT, F, PV | Mã phát hiện khảo sát, quy trình hiện hành, câu hỏi bảng hỏi, câu hỏi phỏng vấn (Hồ sơ khảo sát) |
| LCV | Mã Loại công việc trong danh mục mẫu |
| QA/QC, QC | Đảm bảo chất lượng, kiểm soát chất lượng; QC là vai trò kỹ sư QA/QC của nhà thầu |
| SUS | Thang đo mức dễ dùng của hệ thống, điểm 0–100 |
| PPC | Tỷ lệ công việc hoàn thành đúng kế hoạch |

## 2. Tài liệu tham chiếu

| Tài liệu | Phiên bản | Ghi chú |
| --- | --- | --- |
| Hồ sơ khảo sát Hệ thống quản lý công việc thi công và kiểm soát chất lượng tại công trường cho VINACON | Bản đã khóa, 2026 | Nguồn của phát hiện KS-01–KS-24 và quy trình hiện hành HT01–HT11 |
| Bộ công cụ và kết quả khảo sát VINACON | 2026 | Câu hỏi bảng hỏi F-xx, phỏng vấn PV-xx-nn |
| Tài liệu yêu cầu nghiệp vụ (BRD) của hệ thống | Bản đã khóa, 2026 | Nguồn của BR-01–BR-17, RL-01–RL-20, MT-01–MT-17, AS-01–AS-08, CT-01–CT-06 |
| ISO/IEC/IEEE 29148:2018 Systems and software engineering – Life cycle processes – Requirements engineering | 2018 | Khung của tài liệu này |
| ISO/IEC 25010:2011 Systems and software engineering – Systems and software Quality Requirements and Evaluation (SQuaRE) – System and software quality models | 2011 | Các đặc tính chất lượng dùng để nhóm yêu cầu phi chức năng ở mục 3.3 |
| Luật Xây dựng số 135/2025/QH15 | Hiệu lực từ 01/7/2026 | CT-01 |
| Nghị định số 207/2026/NĐ-CP về quản lý chất lượng, thi công xây dựng và bảo trì công trình xây dựng | 15/6/2026 | CT-01, CT-04 |
| Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15 | Hiệu lực từ 01/01/2026 | CT-02 |
| Luật An toàn, vệ sinh lao động số 84/2015/QH13 | 2015, kèm văn bản sửa đổi | CT-03 |
| ISO 9001:2015 Quality management systems – Requirements | 2015 | Mục 7.5.3, 8.5.2, 8.7; CT-04, MT-12 |
| Brooke (1996), SUS: A "quick and dirty" usability scale; Bangor, Kortum, Miller (2009), Determining what individual SUS scores mean | 1996; 2009 | Thang đo và ngưỡng SUS của NFR-05 |
| Ballard (2000), The Last Planner System of production control; Ballard, Howell (2003), An update on Last Planner | 2000; 2003 | Định nghĩa PPC dùng ở FR-45 |

## 3. Yêu cầu cụ thể

### 3.1 Giao diện bên ngoài

Hệ thống giao tiếp với năm vai trò người dùng qua Web và Mobile, với camera và bộ nhớ của điện thoại, và với dịch vụ thông báo đẩy của hệ điều hành; không có giao diện với phần mềm khác.

| Loại giao diện | Nội dung |
| --- | --- |
| Người dùng | Ứng dụng Web trên trình duyệt cho Quản trị viên, Quản lý dự án, Điều phối viên, QC; ứng dụng Mobile cho Quản lý dự án, Điều phối viên, QC, Tổ trưởng. Chức năng từng kênh theo bảng phân kênh ở mục 1.3.3; giao diện tiếng Việt (NFR-07, NFR-08). |
| Phần cứng | Camera của điện thoại hoặc máy tính bảng để QC chụp ảnh kiểm (FR-38); bộ nhớ trong của máy để lưu dữ liệu ghi khi mất kết nối (FR-53). |
| Phần mềm khác | Dịch vụ thông báo đẩy của Android và iOS (FR-51, DP-01). |
| Truyền thông | Internet qua mạng di động hoặc Wi-Fi; mọi kết nối được mã hóa (NFR-13). |

### 3.2 Chức năng

Mỗi chức năng được đặc tả theo đầu vào, quá trình xử lý, đầu ra, kèm người thực hiện, kênh (Web, Mobile) và truy vết về quy trình QT, yêu cầu nghiệp vụ BR, quy tắc nghiệp vụ RL và phát hiện khảo sát KS. Mỗi FR có một mã kiểm chứng TC cùng số ở mục 4. Các chức năng được nhóm theo 15 quy trình và nhóm dịch vụ dùng chung. Mức ưu tiên của mỗi FR lấy theo mức cao nhất trong các BR mà FR truy vết: BR-10, BR-14, BR-17 mức Trung bình, các BR còn lại mức Cao (BRD).

#### 3.2.1 Sơ đồ luồng dữ liệu

**DFD mức khung cảnh.** Hệ thống ở giữa, sáu tác nhân ngoài với các luồng dữ liệu dưới đây.

| Tác nhân ngoài | Dữ liệu vào hệ thống | Dữ liệu hệ thống trả ra |
| --- | --- | --- |
| Quản trị viên | Tài khoản, khóa tài khoản; Tổ, thành viên Tổ, đổi Tổ trưởng; dự án mới và Quản lý dự án được chỉ định | Danh sách tài khoản, Tổ; việc đang giữ khi khóa; lịch sử thay đổi |
| Quản lý dự án | Thông tin dự án, hạng mục, khu vực, thành viên, Tổ tham gia; ban hành danh mục; ngưỡng; duyệt ngoại lệ; hủy, mở lại Công việc; xử lý vướng mắc cấp dự án | Bảng tổng quan, báo cáo, cảnh báo quá hạn, thông báo, file xuất |
| Điều phối viên | Công việc, việc tiền nhiệm, giao Tổ; quyết định xét yêu cầu, thu hồi; điều chỉnh, tạm dừng; nhật ký; xử lý vướng mắc; xác nhận Hoàn tất | Bảng theo dõi, báo cáo, thông báo, file xuất |
| QC | Loại công việc và danh mục đề xuất; kết quả kiểm và ảnh; vướng mắc | Hàng chờ kiểm, tiêu chí kiểm, báo cáo chất lượng, phiếu PDF, thông báo |
| Tổ trưởng | Tiếp nhận; yêu cầu xem xét; kết quả checklist; yêu cầu kiểm; xin ngoại lệ; bắt đầu; tiến độ, nhật ký; Thi công xong; vướng mắc; báo cáo cấp tổ | Công việc được giao, tiêu chí kiểm, kết quả kiểm, thông báo đẩy |
| Dịch vụ thông báo đẩy | Trạng thái gửi | Nội dung thông báo và thiết bị nhận |

##### Sơ đồ DFD mức khung cảnh

**DFD mức đỉnh.** Hệ thống tách thành 16 tiến trình: QT01–QT15 và DC (dịch vụ dùng chung), đọc và ghi 10 kho dữ liệu D1–D10 (thành phần mỗi kho ở mục 3.4). Mọi tiến trình có ghi dữ liệu đều gửi sự kiện cho DC; DC ghi thông báo (D9) và nhật ký truy vết (D10), nên hai kho này không ghi lại ở từng dòng.

| Tiến trình | Tác nhân | Kho đọc | Kho ghi |
| --- | --- | --- | --- |
| QT01 Quản lý tài khoản và phân quyền | Quản trị viên; mọi người dùng | D1, D2, D3, D5, D8 | D1 |
| QT02 Quản lý nguồn lực và Tổ thi công | Quản trị viên, Tổ trưởng, Quản lý dự án, Điều phối viên | D1, D2, D3, D5, D7 | D2 |
| QT03 Thiết lập dự án | Quản trị viên, Quản lý dự án | D1, D2, D3, D5, D8 | D1, D3 |
| QT04 Thiết lập danh mục chất lượng | QC, Quản lý dự án | D3, D4 | D3, D4 |
| QT05 Lập và giao Công việc cho Tổ | Điều phối viên | D1, D2, D3, D4, D5 | D5 |
| QT06 Tiếp nhận Công việc | Tổ trưởng | D4, D5 | D5 |
| QT07 Đổi Tổ | Tổ trưởng, Điều phối viên | D1, D3, D5, D6, D7, D8 | D5, D6, D7, D8 |
| QT08 Kiểm tra điều kiện sẵn sàng và bắt đầu | Tổ trưởng, Điều phối viên, Quản lý dự án | D4, D5, D6, D7 | D5, D6, D7 |
| QT09 Thực hiện và cập nhật hiện trường | Tổ trưởng, Điều phối viên | D4, D5, D7 | D5, D7 |
| QT10 Xử lý vướng mắc | Tổ trưởng, QC, Điều phối viên, Quản lý dự án | D1, D2, D3, D5, D7, D8 | D8 |
| QT11 Theo dõi tiến độ và điều chỉnh Công việc | Điều phối viên, Quản lý dự án | D3, D5, D6, D7, D8 | D5, D6, D7 |
| QT12 Kiểm tra chất lượng | QC | D3, D4, D5, D7 | D5, D7 |
| QT13 Khắc phục và kiểm tra lại | Tổ trưởng, QC | D3, D5, D7 | D5, D7 |
| QT14 Báo cáo cấp tổ và xác nhận Hoàn tất | Tổ trưởng, Điều phối viên, Quản lý dự án | D1, D2, D3, D5, D7, D8 | D5, D7 |
| QT15 Báo cáo, thống kê và truy vết | Quản lý dự án, Điều phối viên, QC, Tổ trưởng, Quản trị viên | D1–D8, D10 | Không (xuất file) |
| DC Dịch vụ dùng chung | Mọi người dùng; dịch vụ thông báo đẩy | D1, D2, D3 | D9, D10; D5, D7, D8 (dữ liệu gửi lại) |

##### Sơ đồ DFD mức đỉnh

**DFD dưới đỉnh.** Mỗi FR là một tiến trình con của tiến trình quy trình tương ứng; dữ liệu vào, ra chi tiết ở bảng đặc tả của từng FR.

| FR | Tác nhân | Kho đọc | Kho ghi |
| --- | --- | --- | --- |
| FR-01 | Mọi người dùng | D1 | — |
| FR-02 | Quản trị viên | D1, D2, D3, D8 | D1 |
| FR-03 | Mọi người dùng, Quản trị viên | D1 | D1 |
| FR-04 | (hệ thống) | D1, D2, D3, D5 | — |
| FR-05 | Quản trị viên | D1, D2, D5 | D2 |
| FR-06 | Quản trị viên, Tổ trưởng | D2 | D2 |
| FR-07 | Quản trị viên | D1, D2, D5 | D2 |
| FR-08 | Quản trị viên, Quản lý dự án, Điều phối viên | D2, D3, D5, D7 | — |
| FR-09 | Quản trị viên, Quản lý dự án | D1, D5, D8 | D1, D3 |
| FR-10 | Quản lý dự án | D3, D5 | D3 |
| FR-11 | Quản lý dự án, Quản trị viên | D1, D3, D5, D8 | D1 |
| FR-12 | Quản lý dự án | D2, D3, D5 | D3 |
| FR-13 | QC | D3, D4 | D4 |
| FR-14 | QC, Quản lý dự án | D4 | D4 |
| FR-15 | Quản lý dự án | D3 | D3 |
| FR-16 | Điều phối viên | D1, D3, D4 | D5 |
| FR-17 | Điều phối viên | D5 | D5 |
| FR-18 | Điều phối viên | D2, D3, D4, D5 | D5 |
| FR-19 | Tổ trưởng | D4, D5 | D5 |
| FR-20 | Tổ trưởng | D5 | D6 |
| FR-21 | Điều phối viên | D1, D3, D5, D6, D7, D8 | D5, D6, D7, D8 |
| FR-22 | Tổ trưởng | D4, D5 | D5 |
| FR-23 | Tổ trưởng | D4, D5, D7 | D7 |
| FR-24 | Tổ trưởng, Điều phối viên, Quản lý dự án | D4, D5, D6 | D5, D6 |
| FR-25 | Tổ trưởng | D4, D5, D6, D7 | D5 |
| FR-26 | Tổ trưởng | D5 | D5 |
| FR-27 | Tổ trưởng, Điều phối viên | D5 | D5 |
| FR-28 | Tổ trưởng | D4, D5, D7 | D5, D7 |
| FR-29 | Tổ trưởng, QC, Điều phối viên | D1, D2, D3, D5, D7 | D8 |
| FR-30 | Người xử lý | D1, D2, D3, D5, D8 | D8 |
| FR-31 | Người xử lý, người ghi nhận | D1, D2, D3, D5, D8 | D8 |
| FR-32 | (hệ thống) | D1, D3, D8 | D8 |
| FR-33 | Điều phối viên, Quản lý dự án | D3, D5, D8 | — |
| FR-34 | Điều phối viên | D5 | D5 |
| FR-35 | Điều phối viên | D5, D7 | D5, D7 |
| FR-36 | Quản lý dự án | D5, D6, D7, D8 | D5, D6, D7 |
| FR-37 | QC | D3, D5, D7 | — |
| FR-38 | QC | D4, D5, D7 | D5, D7 |
| FR-39 | Tổ trưởng, QC | D5, D7 | D5, D7 |
| FR-40 | (hệ thống) | D3, D7 | — |
| FR-41 | Tổ trưởng; Điều phối viên (gửi thay) | D2, D3, D5 | D5 |
| FR-42 | Điều phối viên | D5, D7, D8 | D5, D7 |
| FR-43 | Quản lý dự án | D1, D2, D3, D5 | D5, D7 |
| FR-44 đến FR-47 | Quản lý dự án, Điều phối viên; QC (FR-44, FR-46) | D3, D5, D7, D8 | — |
| FR-48 | Quản lý dự án, Điều phối viên, QC, Tổ trưởng | D1–D8, D10 | — |
| FR-49 | Quản lý dự án, Điều phối viên, Quản trị viên | D10 | — |
| FR-50 | Quản lý dự án, Điều phối viên, QC | D3, D5, D7, D8 | — (file Excel, PDF) |
| FR-51 | (hệ thống) → người nhận, dịch vụ thông báo đẩy | D1, D2, D3 | D9 |
| FR-52 | (hệ thống) | — | D10 |
| FR-53 | Tổ trưởng, QC | Bộ nhớ trên máy | D5, D7, D8 |

##### Sơ đồ DFD dưới đỉnh 1: QT01 Quản lý tài khoản và phân quyền

##### Sơ đồ DFD dưới đỉnh 2: QT02 Quản lý nguồn lực và Tổ thi công

##### Sơ đồ DFD dưới đỉnh 3: QT03 Thiết lập dự án

##### Sơ đồ DFD dưới đỉnh 4: QT04 Thiết lập danh mục chất lượng

##### Sơ đồ DFD dưới đỉnh 5: QT05 Lập và giao Công việc cho Tổ

##### Sơ đồ DFD dưới đỉnh 6: QT06 Tiếp nhận Công việc

##### Sơ đồ DFD dưới đỉnh 7: QT07 Đổi Tổ

##### Sơ đồ DFD dưới đỉnh 8: QT08 Kiểm tra điều kiện sẵn sàng và bắt đầu

##### Sơ đồ DFD dưới đỉnh 9: QT09 Thực hiện và cập nhật hiện trường

##### Sơ đồ DFD dưới đỉnh 10: QT10 Xử lý vướng mắc

##### Sơ đồ DFD dưới đỉnh 11: QT11 Theo dõi tiến độ và điều chỉnh Công việc

##### Sơ đồ DFD dưới đỉnh 12: QT12 Kiểm tra chất lượng

##### Sơ đồ DFD dưới đỉnh 13: QT13 Khắc phục và kiểm tra lại

##### Sơ đồ DFD dưới đỉnh 14: QT14 Báo cáo cấp tổ và xác nhận Hoàn tất

##### Sơ đồ DFD dưới đỉnh 15: QT15 Báo cáo, thống kê và truy vết

##### Sơ đồ DFD dưới đỉnh 16: DC Dịch vụ dùng chung

#### 3.2.2 QT01 Quản lý tài khoản và phân quyền

Chủ trì: Quản trị viên.

Kích hoạt: có người mới, đổi vai trò, nghỉ việc, quên mật khẩu.

Kết quả: tài khoản hoạt động đúng vai trò, dữ liệu đã phát sinh được giữ khi đổi quyền hay khóa.

| FR-01 | Đăng nhập, đăng xuất |
| --- | --- |
| Người thực hiện | Mọi người dùng |
| Kênh | Web, Mobile |
| Truy vết | QT01; BR-01, BR-17; RL-19; KS-22 |
| Mô tả | Người dùng đăng nhập để mở phiên làm việc và đăng xuất để kết thúc phiên. |
| Đầu vào | Tên đăng nhập (số điện thoại), mật khẩu. |
| Quá trình xử lý | (1) Đúng tên đăng nhập, mật khẩu và tài khoản đang Hoạt động thì mở phiên, hiển thị các dự án và chức năng theo vai trò (FR-04).<br>(2) Sai tên đăng nhập hoặc mật khẩu thì báo "Tên đăng nhập hoặc mật khẩu không đúng", không nói sai phần nào.<br>(3) Tài khoản đã khóa thì từ chối, báo tài khoản đã khóa và hướng liên hệ Quản trị viên.<br>(4) Mật khẩu tạm (tạo mới hoặc vừa đặt lại) thì buộc đổi mật khẩu trước khi vào (FR-03).<br>(5) Đăng xuất thì kết thúc phiên; trên Mobile, còn dữ liệu ghi khi mất kết nối chưa gửi (FR-53) thì cảnh báo trước khi đăng xuất. |
| Đầu ra | Phiên làm việc; thông báo lỗi. |
| Kiểm chứng | TC-01 |

| FR-02 | Quản lý tài khoản |
| --- | --- |
| Người thực hiện | Quản trị viên |
| Kênh | Web |
| Truy vết | QT01; BR-01; RL-05, RL-19; CT-02; KS-22 |
| Mô tả | Tạo, cập nhật, khóa và mở khóa tài khoản; đánh dấu tài khoản Quản trị viên. Vai trò trong từng dự án gán ở FR-09, FR-11; vai trò Tổ trưởng có theo FR-05, FR-07. |
| Đầu vào | Họ tên, số điện thoại, email (không bắt buộc), chức danh, là Quản trị viên hay không, lý do khi khóa. |
| Quá trình xử lý | (1) Tạo: thiếu họ tên hoặc số điện thoại thì báo thiếu; số điện thoại đã thuộc tài khoản khác thì báo trùng, không lưu; hợp lệ thì tạo tài khoản Hoạt động với mật khẩu tạm.<br>(2) Cập nhật thông tin: lưu và ghi nhật ký (FR-52).<br>(3) Khóa: bắt buộc lý do (nghỉ việc, tạm nghỉ…); nếu người này đang là Tổ trưởng hiệu lực, thành viên dự án đang hoạt động hoặc người xử lý vướng mắc đang mở thì hiển thị tên Tổ, tên dự án và số mục đang giữ để Quản trị viên xử lý tiếp (đổi Tổ trưởng ở FR-07, thay Quản lý dự án ở FR-11), vẫn cho khóa, không tự gỡ phân công và báo Quản lý dự án của từng dự án liên quan; phiên đang mở của tài khoản bị kết thúc.<br>(4) Mở khóa: tài khoản trở lại Hoạt động.<br>(5) Không xóa tài khoản; dữ liệu người dùng đã tạo được giữ nguyên (RL-19). |
| Đầu ra | Tài khoản (Hoạt động hoặc Đã khóa); danh sách việc đang giữ khi khóa. |
| Kiểm chứng | TC-02 |

| FR-03 | Đổi và đặt lại mật khẩu |
| --- | --- |
| Người thực hiện | Mọi người dùng (đổi); Quản trị viên (đặt lại) |
| Kênh | Web, Mobile (đổi); Web (đặt lại) |
| Truy vết | QT01; BR-01; KS-22 |
| Mô tả | Người dùng tự đổi mật khẩu; khi quên, Quản trị viên đặt lại mật khẩu tạm. |
| Đầu vào | Mật khẩu hiện tại, mật khẩu mới, nhập lại mật khẩu mới; tài khoản cần đặt lại. |
| Quá trình xử lý | (1) Đổi: mật khẩu hiện tại sai thì báo lỗi; mật khẩu mới không đạt quy tắc độ mạnh (NFR-12) hoặc hai lần nhập khác nhau thì báo lỗi; hợp lệ thì lưu.<br>(2) Đặt lại: người dùng báo Quản trị viên; Quản trị viên chọn tài khoản và đặt lại, hệ thống sinh mật khẩu tạm và buộc đổi ở lần đăng nhập sau.<br>(3) Mỗi lần đổi hoặc đặt lại được ghi nhật ký, không ghi nội dung mật khẩu. |
| Đầu ra | Mật khẩu mới hoặc mật khẩu tạm; thông báo kết quả. |
| Kiểm chứng | TC-03 |

| FR-04 | Kiểm tra quyền theo vai trò và dự án |
| --- | --- |
| Người thực hiện | Hệ thống (tự động, mọi thao tác) |
| Kênh | Web, Mobile |
| Truy vết | QT01; BR-01; RL-05, RL-19; CT-02, CT-05; KS-22 |
| Mô tả | Mỗi yêu cầu xem hoặc thao tác được kiểm theo vai trò của người dùng trong dự án chứa đối tượng. |
| Đầu vào | Người dùng của phiên, thao tác, đối tượng (dự án, Công việc, vướng mắc, lần kiểm…). |
| Quá trình xử lý | (1) Xác định vai trò hiệu lực: Quản trị viên (FR-02); vai trò thành viên dự án (FR-09, FR-11); Tổ trưởng của Tổ đang thuộc dự án (FR-07, FR-12); Điều phối viên chỉ lập, giao, điều chỉnh, xác nhận Công việc trong khu vực phụ trách (FR-11).<br>(2) Thao tác không thuộc quyền của vai trò thì từ chối, báo không có quyền.<br>(3) Dữ liệu ngoài dự án được phân công không hiển thị; Tổ trưởng chỉ thấy Công việc của Tổ mình và trạng thái các việc tiền nhiệm của chúng; Quản trị viên thao tác dữ liệu cấp công ty (tài khoản, Tổ), tạo dự án, chỉ định và thay Quản lý dự án; không thao tác Công việc.<br>(4) Không tự kiểm việc của mình (RL-05): người đang là Tổ trưởng của Tổ thực hiện một Công việc thì không được ghi kết quả kiểm (FR-38) hay xác nhận Hoàn tất (FR-42) cho Công việc đó, kể cả khi người này có vai trò QC hoặc Điều phối viên; thao tác bị từ chối.<br>(5) Vai trò hết hiệu lực, Tổ rút khỏi dự án hoặc tài khoản bị khóa thì mất quyền từ thời điểm đó; dữ liệu cũ giữ nguyên (RL-19). |
| Đầu ra | Cho phép hoặc từ chối thao tác; danh sách dữ liệu đã lọc theo phạm vi. |
| Kiểm chứng | TC-04 |

#### 3.2.3 QT02 Quản lý nguồn lực và Tổ thi công

Chủ trì: Quản trị viên; Tổ trưởng tự cập nhật thành viên Tổ mình.

Kích hoạt: lập Tổ, Công nhân vào hoặc rời Tổ, đổi Tổ trưởng.

Kết quả: Tổ cấp công ty biết được thành phần tại từng thời điểm, sẵn sàng để chọn vào dự án.

| FR-05 | Quản lý Tổ |
| --- | --- |
| Người thực hiện | Quản trị viên |
| Kênh | Web |
| Truy vết | QT02; BR-02; RL-03, RL-19; KS-05 |
| Mô tả | Lập và cập nhật Tổ ở cấp công ty; Quản trị viên quản lý Danh mục nghề dùng chung cho Tổ và Loại công việc. |
| Đầu vào | Mã Tổ, tên Tổ, nghề; tên nghề mới (bắt buộc, tối đa 50 ký tự); Tổ trưởng ban đầu (tài khoản), trạng thái (Hoạt động, Ngừng hoạt động), ghi chú. |
| Quá trình xử lý | (1) Tạo: mã Tổ trùng thì báo trùng; bắt buộc chọn Tổ trưởng là tài khoản đang Hoạt động; hợp lệ thì hệ thống tạo Tổ ở trạng thái Hoạt động, đồng thời tự thêm người được chọn vào danh sách thành viên của Tổ (FR-06) với vai trò Tổ trưởng, tính từ ngày tạo Tổ.<br>(2) Cập nhật tên, nghề, ghi chú: lưu, ghi nhật ký.<br>(3) Ngừng hoạt động: chỉ khi mọi Công việc của Tổ ở mọi dự án đều ở Hoàn tất hoặc Đã hủy; còn thì từ chối và hiển thị số Công việc còn mở theo từng dự án. Tổ Ngừng hoạt động không được chọn vào dự án.<br>(4) Kích hoạt lại: Ngừng hoạt động về Hoạt động; Tổ trưởng hiện tại phải là tài khoản Hoạt động, nếu không thì đổi Tổ trưởng trước (FR-07).<br>(5) Không xóa Tổ (RL-19).<br>(6) Danh mục nghề trên MH-W02 chỉ Quản trị viên thao tác được: thêm, sửa tên, xóa nghề chưa được Tổ hoặc Loại công việc sử dụng. Tên trùng bị báo “Tên nghề đã tồn tại.” ngay tại ô nhập. Nếu nghề đang được dùng, từ chối xóa và hiển thị số Tổ, số Loại công việc đang dùng. Khi thêm nghề từ biểu mẫu Tạo Tổ, quay lại biểu mẫu với nghề mới được chọn và dữ liệu đã nhập được giữ nguyên. Sửa tên nghề cập nhật cách hiển thị tại mọi Tổ và Loại công việc đang tham chiếu đến cùng nghề. |
| Đầu ra | Tổ đã lưu và trạng thái hiện tại; nghề được tạo, đổi tên hoặc xóa khi đủ điều kiện. Khi ngừng hoạt động bị từ chối: danh sách dự án và số Công việc Tổ còn đang làm dở ở mỗi dự án. |
| Kiểm chứng | TC-05 |

| FR-06 | Quản lý thành viên Tổ |
| --- | --- |
| Người thực hiện | Tổ trưởng (Tổ của mình); Quản trị viên (mọi Tổ, sửa khi cần) |
| Kênh | Mobile (Tổ trưởng); Web (Quản trị viên) |
| Truy vết | QT02; BR-02; RL-03, RL-19; CT-02; KS-05 |
| Mô tả | Ghi nhận thành viên Tổ; dòng Tổ trưởng chỉ thay đổi qua FR-05, FR-07. Tổ trưởng tự cập nhật khi có người vào, ra, thay cho việc báo về văn phòng; danh sách chỉ để tham khảo thành phần Tổ, không dùng chấm công, tính lương. Khi Công nhân quay lại, hệ thống cập nhật đúng dòng đã nghỉ, không thêm dòng mới. Không luồng nào khác chặn theo danh sách Công nhân. |
| Đầu vào | Tổ (Tổ trưởng mặc định Tổ của mình), họ tên, ghi chú (không bắt buộc). Từ ngày, đến ngày do hệ thống tự ghi là ngày thao tác; Quản trị viên sửa được khi cần. |
| Quá trình xử lý | (1) Thêm: Tổ trưởng gõ họ tên rồi lưu; thiếu họ tên thì báo thiếu; hợp lệ thì thêm dòng vai trò Công nhân, từ ngày là hôm nay.<br>(2) Nghỉ: Tổ trưởng bấm Nghỉ cạnh tên, hệ thống ghi đến ngày là hôm nay; người quay lại bấm Quay lại trên dòng đã nghỉ, hệ thống giữ nguyên dòng và mã dòng, đặt từ ngày là hôm nay, xóa đến ngày. Quản trị viên sửa ngày: đến ngày trước từ ngày thì báo lỗi.<br>(3) Sửa dòng nhập sai (tên, ngày): lưu và ghi nhật ký nội dung cũ, mới (FR-52).<br>(4) Không xóa dòng (RL-03).<br>(5) Xem thành phần Tổ tại một ngày: các dòng có từ ngày không sau ngày đó và đến ngày trống hoặc không trước ngày đó. |
| Đầu ra | Danh sách thành viên Tổ; thành phần Tổ tại một ngày. |
| Kiểm chứng | TC-06 |

| FR-07 | Đổi Tổ trưởng |
| --- | --- |
| Người thực hiện | Quản trị viên |
| Kênh | Web |
| Truy vết | QT02; BR-02; RL-03, RL-04; KS-05 |
| Mô tả | Thay Tổ trưởng trong một thao tác, đảm bảo Tổ đang hoạt động luôn có đúng một Tổ trưởng hiệu lực. |
| Đầu vào | Tổ, Tổ trưởng mới (tài khoản), lý do. |
| Quá trình xử lý | (1) Tài khoản mới phải đang Hoạt động; chưa có tài khoản thì tạo trước ở FR-02.<br>(2) Khi lưu, hệ thống kết thúc dòng Tổ trưởng cũ và mở dòng Tổ trưởng mới cùng thời điểm, hiệu lực ngay.<br>(3) Công việc vẫn thuộc Tổ, giữ nguyên trạng thái; Tổ trưởng mới thấy và thao tác mọi Công việc của Tổ ở các dự án Tổ đang tham gia; Tổ trưởng cũ mất quyền trên các Công việc đó (FR-04).<br>(4) Thông báo Tổ trưởng mới và Điều phối viên của các dự án có Công việc mở của Tổ (FR-51). |
| Đầu ra | Lịch sử Tổ trưởng; thông báo. |
| Kiểm chứng | TC-07 |

| FR-08 | Tra cứu Tổ |
| --- | --- |
| Người thực hiện | Quản trị viên, Quản lý dự án, Điều phối viên |
| Kênh | Web |
| Truy vết | QT02; BR-02, BR-14; RL-19; KS-05 |
| Mô tả | Tra danh sách Tổ và xem hồ sơ Tổ: nghề, Tổ trưởng hiện tại, thành viên hiện tại, dự án đang tham gia, Công việc đã làm và chất lượng. |
| Đầu vào | Từ khóa (mã, tên Tổ, tên Tổ trưởng), nghề, trạng thái, dự án. |
| Quá trình xử lý | (1) Lọc danh sách theo điều kiện.<br>(2) Hồ sơ Tổ hiển thị số Công việc đã Hoàn tất, tỷ lệ Đạt ở lần kiểm đầu, số lần làm lại.<br>(3) Chi tiết từng Công việc chỉ hiển thị trong dự án người xem được phân công; dự án khác chỉ hiển thị số tổng hợp.<br>(4) Chưa có dữ liệu thì hiển thị chưa có. |
| Đầu ra | Danh sách Tổ; hồ sơ Tổ. |
| Kiểm chứng | TC-08 |

#### 3.2.4 QT03 Thiết lập dự án

Chủ trì: Quản lý dự án.

Kích hoạt: có dự án mới.

Kết quả: dự án có hạng mục, khu vực, thành viên ban chỉ huy và Tổ tham gia, đủ dữ liệu nền để lập Công việc.

| FR-09 | Quản lý dự án |
| --- | --- |
| Người thực hiện | Quản trị viên (tạo dự án, chỉ định Quản lý dự án); Quản lý dự án (phần còn lại) |
| Kênh | Web |
| Truy vết | QT03; BR-03; RL-19; KS-06, KS-22 |
| Mô tả | Tạo, cập nhật, kích hoạt, tạm dừng, kết thúc và mở lại dự án. Trạng thái dự án: Đang chuẩn bị, Đang thực hiện, Tạm dừng, Đã kết thúc. |
| Đầu vào | Mã, tên dự án, Quản lý dự án được chỉ định, địa điểm, chủ đầu tư, ngày bắt đầu và kết thúc dự kiến, mô tả; lý do khi tạm dừng, kết thúc, mở lại. |
| Quá trình xử lý | (1) Tạo: Quản trị viên nhập mã, tên và chỉ định Quản lý dự án (tài khoản Hoạt động); Quản lý dự án nhập các thông tin còn lại; mã trùng hoặc ngày kết thúc trước ngày bắt đầu thì báo lỗi; hợp lệ thì dự án ở Đang chuẩn bị.<br>(2) Kích hoạt: Quản lý dự án chuyển dự án sang Đang thực hiện khi thiết lập xong và dự án có ít nhất một QC hiệu lực, thiếu thì từ chối; Công việc chỉ lập được trong dự án Đang thực hiện.<br>(3) Tạm dừng: không lập, không giao Công việc; Công việc đã có giữ nguyên trạng thái, Công việc cần dừng thì Điều phối viên tạm dừng từng Công việc (FR-35) để không tính trễ hạn; tiếp tục thì về Đang thực hiện.<br>(4) Kết thúc: chỉ khi mọi Công việc ở Hoàn tất hoặc Đã hủy và mọi vướng mắc ở Đã đóng; còn thì từ chối và liệt kê các mục còn mở. Việc không làm nữa thì hủy kèm lý do (FR-36); vướng mắc còn mở được xử lý và xác nhận đóng (FR-31). Dự án Đã kết thúc chỉ còn để xem và tra cứu.<br>(5) Mở lại dự án Đã kết thúc: bắt buộc lý do và có ít nhất một QC hiệu lực, về Đang thực hiện.<br>(6) Mọi lần đổi trạng thái ghi người, thời điểm, lý do (FR-52). |
| Đầu ra | Dự án và trạng thái; danh sách mục còn mở khi kết thúc bị từ chối. |
| Kiểm chứng | TC-09 |

| FR-10 | Quản lý hạng mục, khu vực |
| --- | --- |
| Người thực hiện | Quản lý dự án |
| Kênh | Web |
| Truy vết | QT03; BR-03; KS-06 |
| Mô tả | Khai báo cấu trúc Dự án → Hạng mục → Khu vực làm danh mục vị trí thống nhất để gắn Công việc, kết quả kiểm và báo cáo. |
| Đầu vào | Hạng mục: mã, tên. Khu vực: hạng mục, mã, tên, mô tả vị trí (dải trục, tầng). |
| Quá trình xử lý | (1) Thêm hạng mục: mã trùng trong dự án thì báo trùng.<br>(2) Thêm khu vực thuộc một hạng mục: mã trùng trong hạng mục thì báo trùng.<br>(3) Sửa tên, mô tả: lưu, ghi nhật ký.<br>(4) Xóa: chỉ khi chưa có Công việc gắn; đã có thì không cho xóa, chỉ cho ngừng dùng (không chọn được khi lập Công việc mới, dữ liệu cũ giữ nguyên). |
| Đầu ra | Cây hạng mục, khu vực của dự án. |
| Kiểm chứng | TC-10 |

| FR-11 | Quản lý thành viên dự án và vai trò |
| --- | --- |
| Người thực hiện | Quản lý dự án; Quản trị viên (thay Quản lý dự án) |
| Kênh | Web |
| Truy vết | QT03; BR-01, BR-03; RL-05, RL-19; CT-02, CT-05; KS-22 |
| Mô tả | Phân công ban chỉ huy vào dự án với vai trò Quản lý dự án, Điều phối viên hoặc QC. Tổ trưởng không thêm ở đây mà có quyền theo Tổ được chọn vào dự án (FR-12). |
| Đầu vào | Tài khoản, vai trò trong dự án, khu vực phụ trách (với Điều phối viên), từ ngày, đến ngày khi kết thúc. |
| Quá trình xử lý | (1) Thêm: tài khoản phải đang Hoạt động; một người được giữ nhiều vai trò (RL-05); vai trò đã có hiệu lực thì báo trùng.<br>(2) Kết thúc vai trò: ghi đến ngày, không xóa (RL-19); dự án phải còn ít nhất một Quản lý dự án hiệu lực và, khi dự án Đang thực hiện, ít nhất một QC hiệu lực, nếu không thì từ chối; khi Quản lý dự án duy nhất rời dự án hoặc bị khóa tài khoản, Quản trị viên chỉ định người thay.<br>(3) Điều phối viên lập, giao, điều chỉnh và xác nhận Hoàn tất Công việc trong các khu vực mình phụ trách (CT-05) và xem được toàn dự án; một khu vực có thể có nhiều Điều phối viên. Khu vực chưa có Điều phối viên phụ trách (tài khoản đã khóa không tính) thì chưa lập được Công việc; kết thúc vai trò làm một khu vực đang có Công việc mở hoặc vướng mắc chưa đóng không còn ai phụ trách thì từ chối cho đến khi phân người khác. |
| Đầu ra | Danh sách thành viên dự án và vai trò theo thời gian. |
| Kiểm chứng | TC-11 |

| FR-12 | Chọn Tổ vào dự án, rút Tổ khỏi dự án |
| --- | --- |
| Người thực hiện | Quản lý dự án |
| Kênh | Web |
| Truy vết | QT03; BR-03; RL-03, RL-19; KS-05 |
| Mô tả | Chọn vào dự án các Tổ cấp công ty đã được công ty điều đến công trường; rút Tổ khi Tổ rời công trường. Một Tổ được tham gia nhiều dự án cùng lúc. |
| Đầu vào | Tổ, ngày vào dự án; ngày rút và lý do khi rút. |
| Quá trình xử lý | (1) Chọn: chỉ hiển thị Tổ đang Hoạt động (tra cứu ở FR-08); Tổ đang trong dự án thì báo trùng.<br>(2) Sau khi chọn, Tổ trưởng thấy dự án và Điều phối viên giao được Công việc cho Tổ.<br>(3) Rút: chỉ khi mọi Công việc của Tổ trong dự án đều ở Hoàn tất hoặc Đã hủy; còn thì từ chối và liệt kê các Công việc đó. Công việc ở Chờ Tổ trưởng tổ chức thực hiện, Đã tiếp nhận, Đang thực hiện hoặc Yêu cầu làm lại thì Điều phối viên thu hồi, đổi Tổ (FR-21) hoặc Quản lý dự án hủy (FR-36); Công việc ở Thi công xong, Đạt hoặc Đã báo cáo cấp tổ thì không thu hồi được, phải làm tiếp đến Hoàn tất rồi mới rút Tổ.<br>(4) Rút xong, dữ liệu của Tổ trong dự án giữ nguyên (RL-19); Tổ được chọn lại sau bằng một đợt mới. |
| Đầu ra | Danh sách Tổ của dự án theo thời gian. |
| Kiểm chứng | TC-12 |

#### 3.2.5 QT04 Thiết lập danh mục chất lượng

Chủ trì: QC đề xuất, Quản lý dự án ban hành.

Kích hoạt: có Loại công việc mới hoặc cần đổi tiêu chí.

Kết quả: mỗi Loại công việc có checklist điều kiện bắt đầu, mốc kiểm và tiêu chí kiểm có phiên bản. Danh mục lập theo từng dự án vì Quản lý dự án ban hành ở cấp dự án, và sao chép được từ dự án khác để giữ danh mục thống nhất giữa các dự án (AS-01).

| FR-13 | Quản lý Loại công việc |
| --- | --- |
| Người thực hiện | QC |
| Kênh | Web |
| Truy vết | QT04; BR-04, BR-05; RL-01, RL-06; KS-07 |
| Mô tả | Khai báo các Loại công việc (công tác) của dự án như cốt thép móng, cốp pha, đổ bê tông, xây, trát. |
| Đầu vào | Mã, tên, nghề phù hợp (để gợi ý Tổ khi giao việc, không chặn), mô tả; dự án nguồn khi sao chép. |
| Quá trình xử lý | (1) Tạo: mã trùng trong dự án thì báo trùng.<br>(2) Loại công việc chỉ được chọn khi lập Công việc khi đã có danh mục chất lượng hiệu lực (FR-14).<br>(3) Sao chép từ một dự án khác của công ty: tạo Loại công việc và một bản nháp danh mục từ phiên bản đang hiệu lực của dự án nguồn, giữ nguyên mã để số liệu giữa các dự án so sánh được.<br>(4) Ngừng dùng: không chọn được khi lập Công việc mới; Công việc đã lập giữ nguyên. Không xóa Loại công việc đã có Công việc. |
| Đầu ra | Danh sách Loại công việc của dự án. |
| Kiểm chứng | TC-13 |

| FR-14 | Quản lý danh mục chất lượng |
| --- | --- |
| Người thực hiện | QC (soạn, đề xuất); Quản lý dự án (ban hành) |
| Kênh | Web |
| Truy vết | QT04; BR-04; RL-06, RL-07, RL-08, RL-20; CT-03; KS-07, KS-08, KS-09 |
| Mô tả | Mỗi Loại công việc có một danh mục gồm: checklist điều kiện bắt đầu theo sáu nhóm (mặt bằng, vật tư, nhân lực, việc tiền nhiệm, tài liệu, an toàn), mỗi mục có cờ bắt buộc; các mốc kiểm trước hoặc sau thi công; tiêu chí kiểm của từng mốc. Danh mục có phiên bản: Nháp, Chờ ban hành, Hiệu lực, Hết hiệu lực. |
| Đầu vào | Loại công việc; mục checklist (nhóm, nội dung, bắt buộc); mốc kiểm (tên, trước hoặc sau thi công); tiêu chí (nội dung, cách kiểm hoặc dung sai); ghi chú thay đổi; lý do khi trả về. |
| Quá trình xử lý | (1) QC soạn bản Nháp, mới hoàn toàn hoặc từ phiên bản đang Hiệu lực.<br>(2) Gửi đề xuất: danh mục phải có ít nhất một mốc kiểm sau thi công, mỗi mốc có ít nhất một tiêu chí; thiếu thì báo thiếu; đủ thì chuyển Chờ ban hành và thông báo Quản lý dự án.<br>(3) Quản lý dự án rà để checklist không có mục thời tiết, máy móc, yếu tố bên ngoài (RL-20) rồi ban hành: phiên bản chuyển Hiệu lực, phiên bản trước chuyển Hết hiệu lực và được giữ; không ban hành thì trả về Nháp kèm lý do.<br>(4) Công việc đã lập giữ phiên bản hiệu lực lúc lập; phiên bản mới chỉ áp dụng cho Công việc lập sau (RL-06).<br>(5) Mốc kiểm trước thi công là điểm dừng nội bộ, không được miễn; mục bắt buộc thuộc nhóm an toàn cũng không được miễn (RL-08). |
| Đầu ra | Phiên bản danh mục và trạng thái; thông báo cho Quản lý dự án và QC. |
| Kiểm chứng | TC-14 |

| FR-15 | Cấu hình ngưỡng |
| --- | --- |
| Người thực hiện | Quản lý dự án |
| Kênh | Web |
| Truy vết | QT04; BR-06, BR-09, BR-10, BR-12, BR-16; RL-16, RL-18; KS-01, KS-11, KS-12, KS-13, KS-17 |
| Mô tả | Đặt các ngưỡng thời gian và số lần dùng cho nhắc và cảnh báo trong dự án. |
| Đầu vào | (a) Thời gian chờ Tổ trưởng tiếp nhận trước khi nhắc, mặc định 24 giờ.<br>(b) Số ngày trước hạn để báo sắp đến hạn, mặc định 2 ngày.<br>(c) Thời gian xử lý vướng mắc trước khi nhắc và chuyển cấp, mặc định 48 giờ.<br>(d) Thời gian chờ xét yêu cầu xem xét trước khi nhắc Điều phối viên và báo Quản lý dự án, mặc định 24 giờ.<br>(e) Thời gian chờ QC kiểm trước khi cảnh báo, mặc định 24 giờ.<br>(f) Số lần Không đạt liên tiếp để cảnh báo, mặc định 3 (RL-18). |
| Quá trình xử lý | (1) Giá trị phải là số dương; sai thì báo lỗi.<br>(2) Dự án chưa cấu hình thì dùng giá trị mặc định.<br>(3) Giá trị mới áp dụng từ lúc lưu cho các lần xét sau; nhắc đã gửi không tính lại.<br>(4) Mỗi lần đổi ghi nhật ký. |
| Đầu ra | Bộ ngưỡng của dự án. |
| Kiểm chứng | TC-15 |

#### 3.2.6 QT05 Lập và giao Công việc cho Tổ

Chủ trì: Điều phối viên.

Kích hoạt: có việc cần làm trong dự án Đang thực hiện.

Kết quả: Công việc ở Chờ Tổ trưởng tổ chức thực hiện, hoặc Chưa phân tổ khi mới lập.

| FR-16 | Lập Công việc |
| --- | --- |
| Người thực hiện | Điều phối viên |
| Kênh | Web |
| Truy vết | QT05; BR-05; RL-01, RL-06; CT-05; KS-01, KS-02 |
| Mô tả | Tạo Công việc là một Loại công việc tại một khu vực; hệ thống gắn phiên bản danh mục chất lượng đang hiệu lực. Nhân bản để tạo nhanh các Công việc cùng công tác ở các khu vực khác khi thi công cuốn chiếu. |
| Đầu vào | Hạng mục, khu vực, Loại công việc, tên và nội dung, ngày bắt đầu dự kiến, hạn (ngày phải Thi công xong), khối lượng dự kiến (không bắt buộc) và đơn vị, yêu cầu kỹ thuật, tài liệu tham chiếu (số hiệu và phiên bản bản vẽ); Công việc nguồn và các khu vực đích khi nhân bản. |
| Quá trình xử lý | (1) Khu vực phải thuộc phạm vi phụ trách của Điều phối viên (CT-05), dự án phải Đang thực hiện, Loại công việc phải có danh mục Hiệu lực; thiếu trường bắt buộc hoặc hạn trước ngày bắt đầu thì báo lỗi. Khối lượng nếu nhập phải lớn hơn 0, tối đa hai chữ số thập phân và dùng dấu phẩy; khi có khối lượng phải chọn một đơn vị trong danh sách tấn, kg, m³, m², m, cái, bộ; có đơn vị mà không có khối lượng hoặc ngược lại thì báo lỗi tại trường tương ứng.<br>(2) Lưu: cấp mã Công việc, trạng thái Chưa phân tổ, gắn phiên bản danh mục hiệu lực lúc lập gồm checklist, mốc kiểm và tiêu chí (RL-06).<br>(3) Nhân bản: sao chép Loại công việc, nội dung, khối lượng, yêu cầu kỹ thuật, tài liệu sang mỗi khu vực đích; không sao chép Tổ, việc tiền nhiệm, trạng thái, lịch sử; mỗi bản sao là một Công việc Chưa phân tổ để Điều phối viên chỉnh ngày.<br>(4) Công việc Chưa phân tổ chưa từng giao sửa tự do; sau khi đã giao thì đổi qua FR-34.<br>(5) Công việc Chưa phân tổ chưa từng giao thì Điều phối viên được xóa; đã từng giao thì chỉ hủy được (FR-36). |
| Đầu ra | Công việc Chưa phân tổ kèm danh mục chất lượng đã gắn. |
| Kiểm chứng | TC-16 |

| FR-17 | Khai báo việc tiền nhiệm |
| --- | --- |
| Người thực hiện | Điều phối viên |
| Kênh | Web |
| Truy vết | QT05; BR-05, BR-07; RL-07; KS-01, KS-24 |
| Mô tả | Ghi các Công việc phải Hoàn tất trước khi Công việc này được bắt đầu, thay cho việc quan hệ chờ nhau chỉ nằm trong đầu kỹ sư. |
| Đầu vào | Công việc; danh sách việc tiền nhiệm trong cùng dự án. |
| Quá trình xử lý | (1) Chỉ chọn được Công việc cùng dự án, khác chính nó, chưa Đã hủy.<br>(2) Không cho các Công việc chờ nhau thành vòng, vì khi đó không việc nào bắt đầu được. Ví dụ: Cốp pha móng M3 chờ Cốt thép móng M3, Đổ bê tông móng M3 chờ Cốp pha móng M3; nếu khai thêm Cốt thép móng M3 chờ Đổ bê tông móng M3 thì thành vòng. Khai báo gây vòng bị từ chối và hệ thống hiển thị các Công việc trong vòng.<br>(3) Thêm, bớt việc tiền nhiệm được khi Công việc chưa Đang thực hiện; mỗi lần đổi ghi nhật ký.<br>(4) Hiển thị trạng thái từng việc tiền nhiệm; việc tiền nhiệm Đã hủy được đánh dấu để Điều phối viên khai báo lại.<br>(5) Điều kiện tiền nhiệm được kiểm khi Bắt đầu (FR-25); việc tiền nhiệm chưa xong vẫn giao được Công việc. |
| Đầu ra | Danh sách việc tiền nhiệm của Công việc. |
| Kiểm chứng | TC-17 |

| FR-18 | Giao Công việc cho Tổ |
| --- | --- |
| Người thực hiện | Điều phối viên |
| Kênh | Web |
| Truy vết | QT05; BR-05, BR-16; RL-01, RL-03; CT-05; KS-01, KS-02 |
| Mô tả | Giao mỗi Công việc cho đúng một Tổ đang tham gia dự án. |
| Đầu vào | Một hoặc nhiều Công việc Chưa phân tổ; Tổ. |
| Quá trình xử lý | (1) Chỉ giao trong dự án Đang thực hiện; danh sách chọn chỉ gồm Tổ đang thuộc dự án và Hoạt động; Tổ có nghề khớp Loại công việc được xếp lên đầu, không chặn Tổ khác nghề.<br>(2) Hiển thị các Công việc chưa Hoàn tất của Tổ trong khoảng ngày của Công việc để Điều phối viên thấy tải của Tổ; không chặn, không bắt ghi lý do.<br>(3) Xác nhận giao: Công việc chuyển Chờ Tổ trưởng tổ chức thực hiện; ghi người giao, thời điểm; thông báo đẩy cho Tổ trưởng (FR-51).<br>(4) Chọn nhiều Công việc thì giao cùng lúc cho một Tổ, mỗi Công việc vẫn ghi riêng. |
| Đầu ra | Công việc Chờ Tổ trưởng tổ chức thực hiện; thông báo. |
| Kiểm chứng | TC-18 |

#### 3.2.7 QT06 Tiếp nhận Công việc

Chủ trì: Tổ trưởng.

Kích hoạt: Công việc được giao cho Tổ.

Kết quả: Công việc Đã tiếp nhận, có người và giờ tiếp nhận.

| FR-19 | Tiếp nhận Công việc |
| --- | --- |
| Người thực hiện | Tổ trưởng |
| Kênh | Mobile |
| Truy vết | QT06; BR-04, BR-06, BR-16; RL-02, RL-04; KS-01, KS-03, KS-07 |
| Mô tả | Tổ trưởng xem Công việc được giao cùng tiêu chí kiểm và xác nhận tiếp nhận ở cấp Tổ. Tổ trưởng tự chia việc cho Công nhân ngoài hệ thống. |
| Đầu vào | Công việc ở Chờ Tổ trưởng tổ chức thực hiện. |
| Quá trình xử lý | (1) Danh sách Công việc của Tổ theo trạng thái; chi tiết gồm khu vực, nội dung, ngày, hạn, khối lượng, yêu cầu kỹ thuật, tài liệu tham chiếu, việc tiền nhiệm và trạng thái, checklist điều kiện bắt đầu, mốc kiểm và tiêu chí.<br>(2) Bấm Tiếp nhận: Công việc chuyển Đã tiếp nhận; ghi người, thời điểm; báo người giao. Tiếp nhận chưa có nghĩa là đủ điều kiện bắt đầu.<br>(3) Tổ không thể thực hiện thì gửi yêu cầu xem xét (FR-20); không có thao tác từ chối (RL-02).<br>(4) Quá thời gian chờ tiếp nhận (FR-15) thì nhắc Tổ trưởng và báo người giao. |
| Đầu ra | Công việc Đã tiếp nhận; thông báo cho người giao. |
| Kiểm chứng | TC-19 |

#### 3.2.8 QT07 Đổi Tổ

Chủ trì: Điều phối viên, xét yêu cầu của Tổ trưởng hoặc tự quyết.

Kích hoạt: Tổ không thể thực hiện; Điều phối viên cần đổi Tổ.

Kết quả: phân công được giữ, đổi lịch hoặc thu hồi rồi giao Tổ khác; lịch sử đầy đủ.

| FR-20 | Gửi yêu cầu xem xét |
| --- | --- |
| Người thực hiện | Tổ trưởng |
| Kênh | Mobile |
| Truy vết | QT07; BR-06, BR-16; RL-02, RL-04; KS-04 |
| Mô tả | Tổ trưởng báo Tổ không thể thực hiện Công việc như được giao, kèm lý do, thay cho báo miệng. |
| Đầu vào | Công việc; lý do (thiếu người, quá tải, đang kẹt ở công trình khác, khác); đề xuất (dời lịch, đổi Tổ); ghi chú. |
| Quá trình xử lý | (1) Gửi được khi Công việc ở Chờ Tổ trưởng tổ chức thực hiện, Đã tiếp nhận, Đang thực hiện hoặc Yêu cầu làm lại; mỗi Công việc chỉ có một yêu cầu đang chờ xét.<br>(2) Yêu cầu ở trạng thái Chờ xét; phân công và trạng thái Công việc giữ nguyên (RL-02).<br>(3) Thông báo đẩy cho Điều phối viên phụ trách khu vực.<br>(4) Quá thời gian chờ xét (FR-15) thì nhắc Điều phối viên và báo Quản lý dự án.<br>(5) Tổ trưởng được rút yêu cầu khi chưa được xét (trạng thái Đã rút). |
| Đầu ra | Yêu cầu xem xét Chờ xét; thông báo. |
| Kiểm chứng | TC-20 |

| FR-21 | Xét yêu cầu xem xét, thu hồi và đổi Tổ |
| --- | --- |
| Người thực hiện | Điều phối viên |
| Kênh | Web; Mobile (giữ phân công) |
| Truy vết | QT07; BR-06, BR-10; RL-02, RL-03, RL-14; CT-05; KS-04 |
| Mô tả | Điều phối viên xét yêu cầu xem xét (giữ phân công, đổi lịch hoặc thu hồi để đổi Tổ), hoặc chủ động thu hồi Công việc khỏi Tổ. |
| Đầu vào | Yêu cầu xem xét hoặc Công việc; quyết định; lý do, phản hồi; lịch mới khi đổi lịch; Tổ mới khi đổi Tổ. |
| Quá trình xử lý | (1) Giữ phân công: ghi phản hồi cách xử lý; cần thì ghi vướng mắc (FR-29).<br>(2) Đổi lịch: cập nhật ngày theo FR-34 ngay trong thao tác xét.<br>(3) Thu hồi: được khi Công việc ở Chờ Tổ trưởng tổ chức thực hiện, Đã tiếp nhận, Đang thực hiện hoặc Yêu cầu làm lại; Công việc về Chưa phân tổ (bảng 3.6.1, dòng 4); chọn Tổ mới ngay thì giao tiếp theo FR-18 trong cùng thao tác. Không thu hồi khi Thi công xong hoặc từ Đạt trở đi.<br>(4) Khi thu hồi, hệ thống tự: chuyển yêu cầu xem xét đang chờ, ngoại lệ chờ duyệt và yêu cầu kiểm đang chờ của Công việc sang Đã rút kèm lý do; đưa kết quả checklist điều kiện bắt đầu về Chưa đạt (mốc trước thi công đã Đạt giữ nguyên); chuyển vướng mắc chưa đóng ở cấp Trong Tổ sang cấp Điều phối; chuyển quyền của Tổ trưởng Tổ cũ trên vướng mắc theo mục 3.6.2.<br>(5) Lịch sử Tổ cũ, các lần kiểm và mốc đã Đạt giữ nguyên; Tổ mới làm tiếp phần chưa xong và phải tiếp nhận, rà điều kiện, Bắt đầu lại.<br>(6) Mỗi quyết định ghi người, thời điểm, lý do (RL-14); thông báo Tổ trưởng Tổ cũ và Tổ mới. |
| Đầu ra | Yêu cầu Đã xét kèm kết quả; Công việc cập nhật phân công hoặc lịch. |
| Kiểm chứng | TC-21 |

#### 3.2.9 QT08 Kiểm tra điều kiện sẵn sàng và bắt đầu

Chủ trì: Tổ trưởng; QC kiểm mốc trước thi công; Quản lý dự án duyệt ngoại lệ.

Kích hoạt: Công việc Đã tiếp nhận và đến lịch.

Kết quả: Công việc Đang thực hiện khi đủ điều kiện.

| FR-22 | Rà checklist điều kiện bắt đầu |
| --- | --- |
| Người thực hiện | Tổ trưởng |
| Kênh | Mobile |
| Truy vết | QT08; BR-07; RL-07, RL-20; CT-03; KS-08, KS-09 |
| Mô tả | Tổ trưởng kiểm từng mục checklist điều kiện bắt đầu của Công việc và ghi kết quả. |
| Đầu vào | Công việc Đã tiếp nhận; kết quả từng mục (Đạt, Chưa đạt); ghi chú. |
| Quá trình xử lý | (1) Hiển thị checklist theo sáu nhóm, đánh dấu mục bắt buộc; nhóm việc tiền nhiệm kèm trạng thái các việc tiền nhiệm do hệ thống lấy.<br>(2) Tổ trưởng ghi kết quả từng mục, lưu được nhiều lần; mỗi lần đổi ghi nhật ký.<br>(3) Mục bắt buộc Chưa đạt thì hệ thống mời ghi vướng mắc gắn mục đó (FR-29); thời tiết, máy móc, yếu tố bên ngoài ghi bằng vướng mắc (RL-20).<br>(4) Hiển thị tóm tắt: số mục bắt buộc chưa đạt, việc tiền nhiệm chưa Hoàn tất, mốc kiểm trước thi công chưa Đạt. |
| Đầu ra | Kết quả checklist của Công việc. |
| Kiểm chứng | TC-22 |

| FR-23 | Yêu cầu kiểm mốc trước thi công |
| --- | --- |
| Người thực hiện | Tổ trưởng |
| Kênh | Mobile |
| Truy vết | QT08; BR-07, BR-11, BR-16; RL-07, RL-08; KS-09, KS-13 |
| Mô tả | Tổ trưởng báo QC kiểm mốc trước thi công (điểm dừng nội bộ) qua hàng chờ, thay cho cuộc gọi. |
| Đầu vào | Công việc Đã tiếp nhận; mốc kiểm trước thi công; ghi chú. |
| Quá trình xử lý | (1) Chỉ gửi cho mốc trước thi công mà kết quả mới nhất chưa là Đạt và chưa có yêu cầu đang chờ.<br>(2) Yêu cầu vào hàng chờ kiểm (FR-37); thông báo đẩy cho QC.<br>(3) Kết quả do QC ghi ở FR-38 và không đổi trạng thái Công việc (RL-07); Không đạt thì Tổ khắc phục rồi gửi lại yêu cầu.<br>(4) Tổ trưởng được rút yêu cầu khi QC chưa ghi kết quả. |
| Đầu ra | Yêu cầu kiểm trong hàng chờ QC; thông báo. |
| Kiểm chứng | TC-23 |

| FR-24 | Xin và duyệt ngoại lệ điều kiện bắt đầu |
| --- | --- |
| Người thực hiện | Tổ trưởng hoặc Điều phối viên (xin); Quản lý dự án (duyệt) |
| Kênh | Mobile (xin); Web, Mobile (duyệt) |
| Truy vết | QT08; BR-07; RL-08; CT-03, CT-05; KS-09 |
| Mô tả | Khi cần làm có điều kiện, xin miễn một số điều kiện chưa đạt; Quản lý dự án duyệt hoặc không, có lưu lại, thay cho việc đồng ý bằng lời. |
| Đầu vào | Công việc ở Chờ Tổ trưởng tổ chức thực hiện hoặc Đã tiếp nhận; điều kiện xin miễn (mục bắt buộc chưa đạt, việc tiền nhiệm chưa Hoàn tất); lý do, rủi ro, biện pháp; quyết định và ý kiến của Quản lý dự án. |
| Quá trình xử lý | (1) Không chọn được mục bắt buộc nhóm an toàn và mốc kiểm trước thi công (RL-08, CT-03); việc tiền nhiệm chỉ được xin miễn khi đã Thi công xong, Đạt hoặc Đã báo cáo cấp tổ, không xin miễn khi chưa Thi công xong hoặc đang Yêu cầu làm lại (RL-07).<br>(2) Gửi: thông báo đẩy cho Quản lý dự án, báo Điều phối viên phụ trách.<br>(3) Quản lý dự án quyết: Duyệt thì các điều kiện xin miễn được ghi là Được miễn (không còn chặn Bắt đầu), kèm người duyệt, thời điểm, lý do; Không duyệt thì ghi ý kiến, các điều kiện giữ nguyên Chưa đạt. Cả hai trường hợp đều thông báo cho người xin.<br>(4) Ngoại lệ đã duyệt chỉ áp dụng cho Công việc đã xin và Tổ đang giữ Công việc đó. Khi Công việc bị thu hồi để giao Tổ khác, ngoại lệ hết hiệu lực; Tổ mới cần thì xin lại.<br>(5) Ngoại lệ về việc tiền nhiệm dùng khi cần làm gối đầu: việc trước đã làm xong ngoài hiện trường nhưng chưa Hoàn tất trên hệ thống, việc sau xin bắt đầu luôn thay vì chờ. Ví dụ: Xây tường trục A đã Đạt, đang chờ báo cáo cấp tổ và xác nhận Hoàn tất; Tổ trát xin miễn điều kiện tiền nhiệm để bắt đầu Trát tường trục A. |
| Đầu ra | Ngoại lệ Đã duyệt hoặc Không duyệt; thông báo. |
| Kiểm chứng | TC-24 |

| FR-25 | Bắt đầu Công việc |
| --- | --- |
| Người thực hiện | Tổ trưởng |
| Kênh | Mobile |
| Truy vết | QT08; BR-07; RL-07, RL-08; CT-03; KS-08, KS-24 |
| Mô tả | Tổ trưởng bấm Bắt đầu; hệ thống chỉ cho bắt đầu khi đủ điều kiện. |
| Đầu vào | Công việc Đã tiếp nhận. |
| Quá trình xử lý | (1) Kiểm: mọi mục bắt buộc Đạt hoặc được miễn; mọi việc tiền nhiệm Hoàn tất, hoặc được miễn và không đang Yêu cầu làm lại; kết quả mới nhất của mọi mốc kiểm trước thi công là Đạt (RL-07, RL-08).<br>(2) Thiếu điều kiện thì từ chối và liệt kê từng điều kiện còn thiếu.<br>(3) Đủ điều kiện thì Công việc chuyển Đang thực hiện; ghi người và thời điểm bắt đầu thực tế; báo Điều phối viên.<br>(4) Bắt đầu cần có kết nối, không thực hiện khi mất kết nối (BR-17). |
| Đầu ra | Công việc Đang thực hiện hoặc danh sách điều kiện còn thiếu. |
| Kiểm chứng | TC-25 |

#### 3.2.10 QT09 Thực hiện và cập nhật hiện trường

Chủ trì: Tổ trưởng, thao tác thay Công nhân.

Kích hoạt: Công việc Đang thực hiện.

Kết quả: Công việc Thi công xong, vào hàng chờ QC.

| FR-26 | Cập nhật tiến độ |
| --- | --- |
| Người thực hiện | Tổ trưởng |
| Kênh | Mobile |
| Truy vết | QT09; BR-08, BR-17; RL-04; KS-03, KS-10, KS-21 |
| Mô tả | Tổ trưởng cập nhật tiến độ của Công việc theo bước (mức hoàn thành ước lượng) bằng một lần chạm, kèm khối lượng và một dòng nhật ký nếu có, thay cho báo miệng cuối ngày. |
| Đầu vào | Công việc Đang thực hiện hoặc Yêu cầu làm lại; bước tiến độ, chọn một trong bốn bước 25%, 50%, 75%, Hoàn tất; khối lượng làm trong ngày theo đơn vị cố định của Công việc (không bắt buộc, chỉ hiện khi Công việc có khối lượng dự kiến); dòng nhật ký: hôm nay làm gì, số người (không bắt buộc; lưu theo FR-27). |
| Quá trình xử lý | (1) Lưu bước mới kèm người, thời điểm; cập nhật nhiều lần được, không bắt buộc ngày nào cũng cập nhật; lịch sử được giữ. Khối lượng nhập phải lớn hơn 0, tối đa hai chữ số thập phân. Có nhập khối lượng thì hệ thống cộng dồn và hiển thị ngay cùng khối lượng dự kiến (ví dụ “Cộng dồn 3,2 / 5,0 tấn”); vượt khối lượng dự kiến vẫn lưu sau xác nhận mức vượt theo cộng dồn và cần xác nhận lần hai khi một lần nhập lớn hơn cả khối lượng dự kiến.<br>(2) Ghi được khi mất kết nối (FR-53). Khi gửi lên mà Công việc đang Tạm dừng hoặc đã chuyển trạng thái khác, vẫn lưu dòng tiến độ nhưng không cộng dồn, đồng thời báo Tổ trưởng.<br>(3) Điều phối viên xem tiến độ trên Công việc và bảng theo dõi (FR-33).<br>(4) Bước tiến độ Hoàn tất không tự chuyển Công việc sang Thi công xong; Tổ trưởng vẫn phải báo Thi công xong (FR-28). |
| Đầu ra | Tiến độ của Công việc. |
| Kiểm chứng | TC-26 |

// Cần xác thực khi khảo sát thực tế: Nhóm chốt cách điều chỉnh một dòng tiến độ đã lưu sai, gồm việc có cho phép ghi dòng điều chỉnh số âm hay không, trước khi triển khai.

| FR-27 | Ghi nhật ký |
| --- | --- |
| Người thực hiện | Tổ trưởng, Điều phối viên |
| Kênh | Mobile; Web (Điều phối viên) |
| Truy vết | QT09; BR-08, BR-17; RL-11; KS-10, KS-20 |
| Mô tả | Ghi nhật ký ngắn bằng chữ gắn với Công việc, làm nguồn cho nhật ký và báo cáo ngày. Tổ trưởng thường ghi ngay trên màn hình cập nhật tiến độ (FR-26); cũng ghi riêng được khi không đổi tiến độ, ví dụ “mưa nghỉ 30 phút”. |
| Đầu vào | Công việc, ngày, nội dung, số người làm (không bắt buộc). |
| Quá trình xử lý | (1) Lưu với người ghi, thời điểm; không yêu cầu ảnh (chỉ QC chụp ảnh, RL-11).<br>(2) Nhật ký không sửa, không xóa; ghi sai thì ghi thêm dòng đính chính.<br>(3) Nhật ký ghi kèm cập nhật tiến độ được lưu cùng khi mất kết nối (FR-53).<br>(4) Điều phối viên xem nhật ký theo ngày, khu vực để lập nhật ký và báo cáo ngày (FR-45, FR-50). |
| Đầu ra | Dòng nhật ký của Công việc. |
| Kiểm chứng | TC-27 |

| FR-28 | Báo Thi công xong |
| --- | --- |
| Người thực hiện | Tổ trưởng |
| Kênh | Mobile |
| Truy vết | QT09; BR-08, BR-11, BR-17; RL-04, RL-09; KS-13, KS-14 |
| Mô tả | Tổ trưởng báo Tổ đã làm xong phạm vi được giao; Công việc vào hàng chờ QC. Thi công xong chưa có nghĩa là đạt chất lượng. |
| Đầu vào | Công việc Đang thực hiện; ghi chú. |
| Quá trình xử lý | (1) Công việc chuyển Thi công xong; ghi người, thời điểm; các mốc kiểm sau thi công chưa Đạt vào hàng chờ kiểm (FR-37); thông báo đẩy cho QC, báo Điều phối viên.<br>(2) Rút lại khi bấm nhầm: Tổ trưởng rút lại được lần báo Thi công xong nếu QC chưa ghi lần kiểm nào sau lần báo đó; Công việc quay về trạng thái ngay trước khi báo (thường là Đang thực hiện) và rời hàng chờ kiểm, QC được báo để không ra kiểm nhầm; không áp dụng cho Công việc Thi công xong do Quản lý dự án mở lại (FR-43), vì trường hợp đó không do Tổ trưởng báo.<br>(3) Ghi được khi mất kết nối; thời điểm báo là thời điểm ghi trên máy (FR-53).<br>(4) Báo đã khắc phục từ Yêu cầu làm lại theo FR-39. |
| Đầu ra | Công việc Thi công xong trong hàng chờ QC; thông báo. |
| Kiểm chứng | TC-28 |

#### 3.2.11 QT10 Xử lý vướng mắc

Chủ trì: người ghi nhận và người xử lý theo cấp.

Kích hoạt: có trở ngại chặn hoặc làm chậm Công việc.

Kết quả: vướng mắc Đã đóng, lưu nội dung, người ghi, người xử lý, cách giải quyết và thời điểm.

| FR-29 | Ghi nhận vướng mắc |
| --- | --- |
| Người thực hiện | Tổ trưởng, QC, Điều phối viên |
| Kênh | Mobile; Web (Điều phối viên) |
| Truy vết | QT10; BR-09, BR-17; RL-16, RL-18, RL-20; KS-11, KS-17 |
| Mô tả | Ghi mọi trở ngại gắn với Công việc ngay lúc xảy ra để làm căn cứ xác định nguyên nhân chậm. |
| Đầu vào | Công việc; loại (vật tư, mặt bằng, nhân lực, thời tiết, máy móc, tài liệu và bản vẽ, nhà thầu khác, an toàn, khác); cấp xử lý (Trong Tổ, Điều phối, Dự án; hệ thống chọn sẵn, người ghi đổi được khi cần); nội dung; có chặn Công việc hay không; mục checklist hoặc lần kiểm Không đạt liên quan (không bắt buộc). |
| Quá trình xử lý | (1) Bắt buộc có Công việc, loại, cấp xử lý và nội dung; thiếu mục nào thì hệ thống báo thiếu mục đó. Công việc còn Chưa phân tổ thì không chọn được cấp Trong Tổ, vì chưa có Tổ trưởng để nhận. Cấp xử lý được chọn sẵn để người ghi không phải chọn: Tổ trưởng ghi thì là Điều phối, vì việc trong Tổ thì Tổ tự xử lý, không cần ghi; QC ghi khi hiện trường chưa sẵn sàng để kiểm (FR-38) thì là Trong Tổ; các trường hợp khác là Điều phối.<br>(2) Lưu với trạng thái Mới; người xử lý xác định theo cấp: Trong Tổ là Tổ trưởng của Tổ đang giữ Công việc; Điều phối là Điều phối viên phụ trách khu vực, khu vực chưa có ai phụ trách (ví dụ Điều phối viên duy nhất vừa bị khóa tài khoản) thì Quản lý dự án nhận thay; Dự án là Quản lý dự án (RL-16); thông báo đẩy cho người xử lý.<br>(3) Ghi nhận không đổi trạng thái hay phân công của Công việc (RL-16).<br>(4) Khi QC kiểm Không đạt nhưng lỗi do nguyên nhân ngoài Tổ (ví dụ bản vẽ sai, vật tư không đúng), người ghi gắn vướng mắc với lần kiểm đó. Nếu Điều phối viên hoặc Quản lý dự án xác nhận nguyên nhân ngoài Tổ (FR-31) và vướng mắc đã đóng, lần Không đạt đó không bị tính vào số lỗi của Tổ trong báo cáo (RL-18, FR-46).<br>(5) Ghi được khi mất kết nối (FR-53). |
| Đầu ra | Vướng mắc Mới; thông báo cho người xử lý. |
| Kiểm chứng | TC-29 |

| FR-30 | Phân cấp và tiếp nhận xử lý |
| --- | --- |
| Người thực hiện | Người xử lý (Tổ trưởng, Điều phối viên, Quản lý dự án) |
| Kênh | Web, Mobile |
| Truy vết | QT10; BR-09; RL-16; KS-11 |
| Mô tả | Người xử lý nhận vướng mắc hoặc chuyển sang đúng cấp. |
| Đầu vào | Vướng mắc; quyết định (nhận xử lý, chuyển cấp); lý do khi chuyển cấp. |
| Quá trình xử lý | (1) Nhận xử lý: vướng mắc chuyển Đang xử lý; báo người ghi nhận.<br>(2) Sai cấp: chuyển lên hoặc xuống cấp khác kèm lý do; trạng thái giữ nguyên, người xử lý đổi theo cấp mới.<br>(3) Người đang xử lý vướng mắc mà không còn quyền trên Công việc (bị khóa tài khoản, rời dự án, thôi phụ trách khu vực, Tổ bị thu hồi Công việc) thì vướng mắc tự chuyển cho người thay theo bảng ở mục 3.6.2 và thông báo người đó, để vướng mắc không bị treo.<br>(4) Mỗi lần nhận hoặc chuyển cấp ghi người, thời điểm, lý do. |
| Đầu ra | Vướng mắc Đang xử lý hoặc đã đổi người xử lý. |
| Kiểm chứng | TC-30 |

| FR-31 | Cập nhật cách xử lý, đóng vướng mắc |
| --- | --- |
| Người thực hiện | Người xử lý (ghi cách giải quyết); người ghi nhận (xác nhận đóng hoặc chưa đồng ý); Điều phối viên, Quản lý dự án (đánh dấu nguyên nhân ngoài Tổ) |
| Kênh | Web, Mobile |
| Truy vết | QT10; BR-09, BR-13; RL-16, RL-17; KS-11 |
| Mô tả | Ghi cách giải quyết và đóng vướng mắc khi người ghi nhận xác nhận. |
| Đầu vào | Vướng mắc; cách giải quyết; xác nhận hoặc lý do chưa đồng ý. |
| Quá trình xử lý | (1) Người xử lý ghi cách giải quyết (bắt buộc) khi vướng mắc ở Mới hoặc Đang xử lý: vướng mắc chuyển Đã xử lý, báo người ghi nhận; người xử lý cũng là người ghi nhận thì vướng mắc chuyển luôn Đã đóng. Với vướng mắc gắn lần kiểm Không đạt, Điều phối viên phụ trách hoặc Quản lý dự án đánh dấu nguyên nhân có nằm ngoài Tổ hay không; Tổ trưởng không đánh dấu được (RL-18). Cách giải quyết là đổi lịch hay thu hồi đổi Tổ thì thực hiện ở FR-34, FR-21.<br>(2) Người ghi nhận xác nhận thì vướng mắc Đã đóng; chưa đồng ý thì về Đang xử lý kèm lý do bắt buộc.<br>(3) Người ghi nhận mất quyền trên Công việc thì người nhận quyền theo mục 3.6.2 xác nhận.<br>(4) Đóng vướng mắc có chặn Công việc thì báo Tổ trưởng rà lại điều kiện liên quan (FR-22).<br>(5) Vướng mắc chưa đóng chặn hai thao tác: Công việc còn vướng mắc chưa đóng thì Điều phối viên chưa xác nhận Hoàn tất được (RL-17), ví dụ còn vướng mắc “thiếu kê đệm” chưa đóng; dự án còn vướng mắc chưa đóng thì chưa kết thúc dự án được (FR-09). Hệ thống hiển thị danh sách vướng mắc còn mở để người dùng xử lý trước.<br>(6) Không xóa vướng mắc. |
| Đầu ra | Vướng mắc Đã xử lý hoặc Đã đóng; thông báo. |
| Kiểm chứng | TC-31 |

| FR-32 | Nhắc và chuyển cấp vướng mắc quá hạn |
| --- | --- |
| Người thực hiện | Hệ thống (tự động) |
| Kênh | Web, Mobile |
| Truy vết | QT10; BR-09, BR-16; RL-16; KS-11 |
| Mô tả | Không để vướng mắc bị quên: vướng mắc quá thời gian xử lý được nhắc và chuyển lên cấp trên. |
| Đầu vào | Vướng mắc Mới, Đang xử lý, Đã xử lý; thời gian xử lý tối đa của dự án (FR-15). |
| Quá trình xử lý | (1) Định kỳ (NFR-02) hệ thống xét thời gian vướng mắc ở người xử lý hiện tại.<br>(2) Mới hoặc Đang xử lý quá thời gian: chuyển lên cấp trên (Trong Tổ → Điều phối → Dự án), báo cả người xử lý cũ và mới; ở cấp Dự án thì nhắc lại Quản lý dự án. Trạng thái giữ nguyên.<br>(3) Đã xử lý quá thời gian: nhắc người ghi nhận xác nhận.<br>(4) Mỗi lần nhắc, chuyển cấp được ghi lại. |
| Đầu ra | Thông báo nhắc; người xử lý mới. |
| Kiểm chứng | TC-32 |

#### 3.2.12 QT11 Theo dõi tiến độ và điều chỉnh Công việc

Chủ trì: Điều phối viên; Quản lý dự án quyết hủy.

Kích hoạt: sắp đến hạn, quá hạn, lệch kế hoạch, vướng mắc kéo dài, thay đổi yêu cầu.

Kết quả: Công việc có lịch, hạn, nội dung mới, hoặc ở Tạm dừng, Đã hủy; lịch sử đầy đủ.

| FR-33 | Theo dõi tiến độ, cảnh báo sắp và quá hạn |
| --- | --- |
| Người thực hiện | Điều phối viên, Quản lý dự án |
| Kênh | Web, Mobile |
| Truy vết | QT11; BR-10, BR-16; RL-15; KS-12, KS-23 |
| Mô tả | Bảng theo dõi Công việc của dự án; đánh dấu sắp đến hạn, quá hạn, vướng mắc kéo dài và các việc cần chú ý ngay trong ngày. |
| Đầu vào | Bộ lọc: hạng mục, khu vực, Tổ, Loại công việc, trạng thái, khoảng ngày. |
| Quá trình xử lý | (1) Hạn hiệu lực = hạn cộng tổng số ngày Công việc ở Tạm dừng (RL-15); hạn gốc vẫn được giữ để đối chiếu. Ví dụ: hạn 20/10, tạm dừng 3 ngày vì mưa thì hạn hiệu lực là 23/10. Mọi cảnh báo dưới đây tính theo hạn hiệu lực.<br>(2) Sắp đến hạn: còn không quá ngưỡng đến hạn hiệu lực mà Công việc chưa Thi công xong. Ngưỡng của từng Công việc là số nhỏ hơn giữa ngưỡng dự án (FR-15) và (số ngày làm − 1), không nhỏ hơn 0; số ngày làm = hạn − ngày bắt đầu + 1. Ví dụ: Công việc 24/11–24/11 chỉ cảnh báo vào 24/11; 24/11–25/11 cảnh báo từ 24/11; 01/12–10/12 cảnh báo từ 08/12 (ngưỡng dự án 2 ngày); quá hạn: đã qua hạn hiệu lực mà chưa Thi công xong. Mốc so sánh là Thi công xong vì đây là phần việc của Tổ; thời gian chờ QC kiểm không làm Công việc bị quá hạn.<br>(3) Ngay trong ngày quá hạn, Công việc được đánh dấu quá hạn trên bảng theo dõi của Quản lý dự án, đồng thời thông báo cho Điều phối viên phụ trách và Tổ trưởng.<br>(4) Công việc đang có vướng mắc chặn chưa đóng được hiển thị kèm nội dung vướng mắc và số ngày đã mở, để thấy ngay nguyên nhân chậm. Ngoài ra đánh dấu Cần chú ý các Công việc: chờ Tổ trưởng tiếp nhận quá ngưỡng; chờ QC kiểm quá ngưỡng (FR-37); Không đạt liên tiếp đến ngưỡng (FR-40). Các ngưỡng lấy theo FR-15.<br>(5) Chọn một Công việc để xem chi tiết: tiến độ, nhật ký, các lần kiểm, vướng mắc, lịch sử điều chỉnh; từ đó Điều phối viên hoặc Quản lý dự án quyết định điều chỉnh (FR-34–FR-36). |
| Đầu ra | Bảng theo dõi; cảnh báo sắp và quá hạn. |
| Kiểm chứng | TC-33 |

| FR-34 | Đổi lịch, đổi hạn, đổi nội dung |
| --- | --- |
| Người thực hiện | Điều phối viên |
| Kênh | Web |
| Truy vết | QT11; BR-06, BR-10, BR-16; RL-14; CT-05; KS-12 |
| Mô tả | Điều chỉnh ngày bắt đầu, hạn hoặc nội dung của Công việc đã giao và báo ngay cho Tổ để Tổ không làm theo kế hoạch cũ. |
| Đầu vào | Công việc; ngày bắt đầu, hạn, nội dung, khối lượng, yêu cầu kỹ thuật, tài liệu mới; lý do. |
| Quá trình xử lý | (1) Đổi được khi Công việc chưa Hoàn tất, chưa Đã hủy; bắt buộc lý do.<br>(2) Lưu giá trị cũ, mới, người, thời điểm (RL-14).<br>(3) Thông báo đẩy cho Tổ trưởng của Tổ đang giữ; đổi nội dung khi Đang thực hiện thì trạng thái giữ nguyên, Tổ trưởng phải mở xem.<br>(4) Không đổi đơn vị sau khi đã có bất kỳ lần cập nhật tiến độ nào, để tránh cộng dồn lẫn đơn vị. Không đổi Loại công việc hoặc khu vực sau khi đã giao; cần đổi thì hủy và lập Công việc mới. |
| Đầu ra | Công việc cập nhật; lịch sử điều chỉnh; thông báo. |
| Kiểm chứng | TC-34 |

| FR-35 | Tạm dừng, tiếp tục Công việc |
| --- | --- |
| Người thực hiện | Điều phối viên |
| Kênh | Web, Mobile |
| Truy vết | QT11; BR-10; RL-14, RL-15; CT-05; KS-12, KS-23 |
| Mô tả | Dừng Công việc có lý do (mưa, chờ mặt bằng…) mà không tính vào trễ hạn, rồi cho tiếp tục. |
| Đầu vào | Công việc; lý do. |
| Quá trình xử lý | (1) Tạm dừng từ các trạng thái ở bảng 3.6.1 dòng 15; bắt buộc lý do; ghi thời điểm bắt đầu dừng.<br>(2) Trong khi Tạm dừng: không cập nhật tiến độ, không báo Thi công xong, Công việc tạm rời hàng chờ kiểm; vướng mắc vẫn ghi được.<br>(3) Tiếp tục: về trạng thái ngay trước khi dừng; số ngày dừng cộng vào hạn hiệu lực (RL-15); Công việc đang chờ kiểm trở lại hàng chờ; kết quả kiểm gửi lên trong lúc dừng (FR-53) được áp dụng khi tiếp tục.<br>(4) Thông báo Tổ trưởng, và QC nếu Công việc đang chờ kiểm. |
| Đầu ra | Công việc Tạm dừng hoặc trở lại trạng thái trước; thông báo. |
| Kiểm chứng | TC-35 |

| FR-36 | Hủy Công việc |
| --- | --- |
| Người thực hiện | Quản lý dự án |
| Kênh | Web |
| Truy vết | QT11; BR-10; RL-14; CT-05; KS-12 |
| Mô tả | Quản lý dự án hủy Công việc không làm nữa, giữ nguyên toàn bộ lịch sử. |
| Đầu vào | Công việc; lý do. |
| Quá trình xử lý | (1) Công việc ở bất kỳ trạng thái nào cũng hủy được, trừ khi đã Hoàn tất hoặc đã bị hủy; phải ghi lý do, ví dụ “chủ đầu tư bỏ bể nước ngầm 2”.<br>(2) Hủy không xóa dữ liệu: lịch sử, các lần kiểm, ảnh, vướng mắc được giữ nguyên để truy vết (RL-14). Những việc đang chờ của Công việc được dừng lại: Công việc rời hàng chờ kiểm của QC; yêu cầu xem xét và ngoại lệ đang chờ duyệt tự chuyển Đã rút.<br>(3) Hệ thống liệt kê các Công việc đang chờ việc bị hủy (nhận nó làm việc tiền nhiệm) và báo Điều phối viên khai báo lại việc tiền nhiệm cho chúng (FR-17), vì việc đã hủy sẽ không bao giờ Hoàn tất.<br>(4) Vướng mắc chưa đóng của Công việc không tự đóng theo; người xử lý vẫn xử lý và đóng như bình thường theo FR-31.<br>(5) Thông báo việc hủy cho Tổ trưởng, Điều phối viên phụ trách, và cho QC nếu Công việc đang nằm trong hàng chờ kiểm. |
| Đầu ra | Công việc Đã hủy; danh sách Công việc phụ thuộc; thông báo. |
| Kiểm chứng | TC-36 |

#### 3.2.13 QT12 Kiểm tra chất lượng

Chủ trì: QC.

Kích hoạt: Tổ trưởng yêu cầu kiểm mốc trước thi công, hoặc Công việc Thi công xong.

Kết quả: mỗi lần kiểm là một bản ghi không sửa; Công việc chuyển Đạt hoặc Yêu cầu làm lại theo mốc sau thi công.

| FR-37 | Hàng chờ kiểm |
| --- | --- |
| Người thực hiện | QC |
| Kênh | Mobile, Web |
| Truy vết | QT12; BR-11, BR-16; KS-13 |
| Mô tả | Danh sách các yêu cầu kiểm của dự án, thay cho việc QC biết việc chờ kiểm qua cuộc gọi. |
| Đầu vào | Yêu cầu kiểm mốc trước thi công (FR-23); mốc sau thi công của Công việc Thi công xong (FR-28, FR-39, FR-43); yêu cầu kiểm bổ sung của Điều phối viên (FR-42); bộ lọc khu vực, loại mốc. |
| Quá trình xử lý | (1) Mỗi dòng gồm Công việc, khu vực, Tổ, mốc kiểm, loại (trước thi công, sau thi công, kiểm lại), thời điểm vào hàng chờ, thời gian đã chờ.<br>(2) Sắp xếp theo thời gian chờ giảm dần.<br>(3) Mọi QC của dự án thấy toàn bộ hàng chờ, không chia riêng cho từng người; QC nào rảnh thì nhận kiểm. Kiểm lại sau khi sửa cũng vậy: không bắt buộc chính QC đã kiểm lần đầu, ví dụ QC A kiểm Không đạt rồi nghỉ phép thì QC B kiểm lại được, nhờ có sẵn lần kiểm trước và ảnh để đối chiếu.<br>(4) Chờ quá ngưỡng (FR-15) thì nhắc QC và báo Điều phối viên phụ trách.<br>(5) Dòng rời hàng chờ khi có kết quả, khi Tổ trưởng rút lại, khi Công việc bị thu hồi hoặc bị hủy; tạm rời khi Công việc Tạm dừng.<br>(6) Thời gian chờ được lưu để báo cáo (FR-46). |
| Đầu ra | Hàng chờ kiểm; nhắc khi chờ quá lâu. |
| Kiểm chứng | TC-37 |

| FR-38 | Thực hiện kiểm |
| --- | --- |
| Người thực hiện | QC |
| Kênh | Mobile |
| Truy vết | QT12; BR-11, BR-17; RL-05, RL-07, RL-10, RL-11, RL-12; CT-04; KS-14, KS-15, KS-16 |
| Mô tả | QC kiểm một mốc tại hiện trường theo tiêu chí của Loại công việc, chụp ảnh và kết luận Đạt hoặc Không đạt. Đạt là kết quả tự kiểm nội bộ, không thay cho nghiệm thu (RL-12). |
| Đầu vào | Một dòng trong hàng chờ; kết quả từng tiêu chí (Đạt, Không đạt); mô tả lỗi; ảnh chụp bằng camera trong ứng dụng, gắn vào tiêu chí hoặc kết luận; nhận xét. |
| Quá trình xử lý | (1) Hiển thị tiêu chí của mốc theo phiên bản danh mục gắn với Công việc.<br>(2) QC được lưu nháp trên máy; chỉ khi bấm Ghi kết quả mới thành lần kiểm.<br>(3) QC kết luận theo kết quả từng tiêu chí: có ít nhất một tiêu chí Không đạt thì kết luận Không đạt; mọi tiêu chí Đạt thì kết luận Đạt.<br>(4) Không đạt bắt buộc mô tả lỗi cho từng tiêu chí Không đạt và ít nhất một ảnh; Đạt thì ảnh không bắt buộc (RL-11). Ảnh chỉ chụp từ camera trong ứng dụng, kèm thời điểm chụp.<br>(5) Ghi kết quả tạo bản ghi lần kiểm gồm người kiểm, thời điểm, mốc, kết quả từng tiêu chí, ảnh, kết luận, liên kết lần kiểm trước của cùng mốc; không sửa, không xóa (RL-10, CT-04). Ghi sai thì kiểm lại để tạo bản ghi mới.<br>(6) Người kiểm là Tổ trưởng của Tổ thực hiện thì từ chối (RL-05).<br>(7) Sau khi ghi, trạng thái Công việc đổi theo bảng 3.6.1 (RL-07). Mốc sau thi công Không đạt thì Công việc chuyển Yêu cầu làm lại để Tổ sửa. Khi mọi mốc sau thi công đều có kết quả mới nhất là Đạt và không còn mốc nào đang chờ kiểm thì Công việc chuyển Đạt. Mốc trước thi công không làm đổi trạng thái: Đạt thì Tổ trưởng được bấm Bắt đầu; Không đạt thì Tổ sửa rồi yêu cầu kiểm lại, trong lúc đó Công việc chưa bắt đầu được.<br>(8) QC đến mà hiện trường chưa sẵn sàng để kiểm (ví dụ hố móng còn đọng nước, chưa dọn) thì không ghi kết quả kiểm, mà ghi vướng mắc (FR-29) để Tổ xử lý; mốc vẫn nằm trong hàng chờ để kiểm sau.<br>(9) Ghi được khi mất kết nối, kể cả ảnh; thời điểm kiểm là thời điểm ghi trên máy (FR-53).<br>(10) Thông báo đẩy cho Tổ trưởng, báo Điều phối viên. |
| Đầu ra | Lần kiểm; trạng thái Công việc cập nhật; thông báo. |
| Kiểm chứng | TC-38 |

#### 3.2.14 QT13 Khắc phục và kiểm tra lại

Chủ trì: Tổ trưởng tổ chức sửa; QC kiểm lại.

Kích hoạt: Công việc Yêu cầu làm lại.

Kết quả: Công việc Đạt; chuỗi các lần kiểm và sửa còn nguyên để truy vết.

| FR-39 | Khắc phục và kiểm lại |
| --- | --- |
| Người thực hiện | Tổ trưởng (xem lỗi, báo đã khắc phục); QC (kiểm lại) |
| Kênh | Mobile |
| Truy vết | QT13; BR-12, BR-17; RL-10, RL-11, RL-18; KS-16, KS-17, KS-20 |
| Mô tả | Tổ trưởng biết rõ mục lỗi, mô tả và ảnh để Tổ sửa, rồi báo Thi công xong lần nữa; QC kiểm lại thành bản ghi mới. |
| Đầu vào | Công việc Yêu cầu làm lại; ghi chú khắc phục. |
| Quá trình xử lý | (1) Tổ trưởng nhận thông báo và mở lần kiểm Không đạt để biết phải sửa gì: tiêu chí bị lỗi, mô tả lỗi, ảnh QC chụp, nhận xét. Ví dụ: “Khoảng cách thép đáy móng M3 sai 30 mm ở góc A1”, kèm ảnh.<br>(2) Tổ sửa tại hiện trường; trong lúc sửa, Tổ trưởng cập nhật tiến độ và nhật ký như bình thường nếu cần (FR-26, FR-27).<br>(3) Sửa xong, Tổ trưởng bấm “Đã khắc phục”: Công việc chuyển lại Thi công xong, và mốc bị Không đạt vào lại hàng chờ của QC, ghi loại là kiểm lại (FR-37).<br>(4) QC kiểm lại theo FR-38, chấm lại đủ mọi tiêu chí của mốc chứ không chỉ tiêu chí bị lỗi. Kết quả là một lần kiểm mới, nối với lần Không đạt trước đó; lần cũ giữ nguyên (RL-10). Không đạt tiếp thì lặp lại từ bước (1).<br>(5) Lỗi do nguyên nhân ngoài Tổ (bản vẽ sai, vật tư không đúng) thì ghi vướng mắc gắn với lần kiểm Không đạt đó (FR-29); khi Điều phối viên hoặc Quản lý dự án xác nhận và vướng mắc đã đóng thì lần này không tính là lỗi của Tổ (RL-18). Tổ vẫn sửa và QC vẫn kiểm lại như trên.<br>(6) Với mốc trước thi công (Công việc chưa bắt đầu) Không đạt: Tổ sửa rồi Tổ trưởng gửi lại yêu cầu kiểm mốc đó (FR-23), không qua bước “Đã khắc phục” ở trên.<br>(7) Báo đã khắc phục ghi được khi mất kết nối (FR-53). |
| Đầu ra | Công việc Thi công xong chờ kiểm lại; chuỗi lần kiểm. |
| Kiểm chứng | TC-39 |

| FR-40 | Cảnh báo Không đạt lặp lại |
| --- | --- |
| Người thực hiện | Hệ thống (tự động) |
| Kênh | Web, Mobile |
| Truy vết | QT13; BR-12; RL-18; KS-17 |
| Mô tả | Cảnh báo khi một mốc kiểm Không đạt liên tiếp đến ngưỡng để ban chỉ huy xem lại phương án. |
| Đầu vào | Các lần kiểm của một mốc trong một Công việc; ngưỡng số lần (FR-15, mặc định 3). |
| Quá trình xử lý | (1) Đếm số lần Không đạt liên tiếp của cùng mốc; có lần Đạt thì đếm lại từ 0.<br>(2) Đạt ngưỡng thì thông báo Điều phối viên phụ trách và Quản lý dự án để xem lại phương án (thu hồi đổi Tổ, đổi nội dung); mỗi lần Không đạt tiếp theo vẫn cảnh báo.<br>(3) Cảnh báo không đổi trạng thái Công việc. |
| Đầu ra | Cảnh báo Không đạt lặp lại. |
| Kiểm chứng | TC-40 |

#### 3.2.15 QT14 Báo cáo cấp tổ và xác nhận Hoàn tất

Chủ trì: Tổ trưởng (báo cáo cấp tổ); Điều phối viên (xác nhận Hoàn tất); Quản lý dự án (mở lại).

Kích hoạt: Công việc Đạt.

Kết quả: Công việc Hoàn tất, các Công việc phụ thuộc được phép bắt đầu.

| FR-41 | Gửi báo cáo cấp tổ |
| --- | --- |
| Người thực hiện | Tổ trưởng; Điều phối viên phụ trách (gửi thay khi Công việc được mở lại mà Tổ cũ không còn) |
| Kênh | Mobile (Tổ trưởng); Web, Mobile (Điều phối viên gửi thay) |
| Truy vết | QT14; BR-13; RL-09; KS-14 |
| Mô tả | Tổ trưởng gửi báo cáo của Tổ cho Công việc đã Đạt. Báo cáo được điền sẵn từ dữ liệu đã có, trường hợp bình thường chỉ cần xác nhận và gửi. |
| Đầu vào | Công việc Đạt; tóm tắt kết quả (bắt buộc, hệ thống điền sẵn); phần tồn đọng (không bắt buộc). |
| Quá trình xử lý | (1) Khi Công việc chuyển Đạt, hệ thống nhắc Tổ trưởng gửi báo cáo.<br>(2) Màn hình báo cáo điền sẵn tóm tắt từ dữ liệu đã ghi: Loại công việc, khu vực, Tổ, ngày bắt đầu, ngày Thi công xong, ngày Đạt, khối lượng cộng dồn so với dự kiến; ví dụ “Cốt thép móng M3 – Tổ cốt thép 1; bắt đầu 12/10, Thi công xong 15/10, Đạt 16/10; khối lượng 4,2/4,2 tấn”. Tổ trưởng sửa được nếu cần, rồi chọn còn tồn đọng hay không; có thì ghi nội dung (gõ hoặc nói), ví dụ “còn thiếu 4 con kê đệm góc B2”. Tóm tắt bị xóa trống thì báo thiếu.<br>(3) Gửi: Công việc chuyển Đã báo cáo cấp tổ; ghi người, thời điểm; báo Điều phối viên.<br>(4) Bị yêu cầu xem lại thì Tổ trưởng bổ sung và gửi lại; mỗi lần gửi được giữ.<br>(5) Công việc được mở lại (FR-43) mà Tổ cũ đã rút khỏi dự án hoặc Ngừng hoạt động thì không còn Tổ trưởng có quyền gửi. Khi đó Điều phối viên phụ trách gửi báo cáo thay theo các bước trên; báo cáo ghi rõ là gửi thay kèm lý do, ví dụ “Tổ bê tông 2 đã rút khỏi dự án”. |
| Đầu ra | Báo cáo cấp tổ; Công việc Đã báo cáo cấp tổ. |
| Kiểm chứng | TC-41 |

| FR-42 | Xác nhận Hoàn tất hoặc yêu cầu xem lại |
| --- | --- |
| Người thực hiện | Điều phối viên |
| Kênh | Web, Mobile |
| Truy vết | QT14; BR-13; RL-05, RL-09, RL-17; CT-05; KS-11, KS-14, KS-24 |
| Mô tả | Điều phối viên xem báo cáo, kết quả kiểm và vướng mắc còn mở rồi xác nhận Hoàn tất; không có thao tác từ chối, chỉ yêu cầu xem lại. |
| Đầu vào | Công việc Đã báo cáo cấp tổ; quyết định; lý do khi yêu cầu xem lại. |
| Quá trình xử lý | (1) Điều phối viên mở Công việc Đã báo cáo cấp tổ và xem trên một màn hình: báo cáo của Tổ, các lần QC kiểm kèm ảnh, các vướng mắc.<br>(2) Nút xác nhận bị khóa nếu Công việc còn vướng mắc chưa đóng hoặc còn yêu cầu kiểm bổ sung chưa có kết quả; hệ thống liệt kê các mục đó để xử lý trước (RL-17).<br>(3) Người đang là Tổ trưởng của Tổ làm Công việc này không được tự xác nhận, kể cả khi có vai trò Điều phối viên (RL-05).<br>(4) Thấy ổn thì bấm Xác nhận: Công việc chuyển Hoàn tất; ghi người, thời điểm; báo Tổ trưởng. Các Công việc đang chờ việc này mà nay đã đủ việc tiền nhiệm Hoàn tất thì Tổ trưởng của chúng được báo là có thể bắt đầu; ví dụ Cốt thép móng M3 Hoàn tất thì Tổ cốp pha được báo vào làm Cốp pha móng M3.<br>(5) Báo cáo chưa đủ (ví dụ chưa ghi phần tồn đọng đã biết) thì bấm Yêu cầu xem lại kèm lý do: Công việc về Đạt để Tổ trưởng bổ sung và gửi lại. Không có nút từ chối.<br>(6) Nghi ngờ chất lượng (ví dụ ra hiện trường thấy cốp pha bị xê dịch sau khi QC đã kiểm) thì Điều phối viên tạo yêu cầu kiểm bổ sung: mốc sau thi công vào lại hàng chờ của QC (FR-37). Trong lúc chờ, trạng thái Công việc giữ nguyên; QC kiểm Đạt thì xác nhận tiếp được, Không đạt thì Công việc chuyển Yêu cầu làm lại (bảng 3.6.1, dòng 9). |
| Đầu ra | Công việc Hoàn tất hoặc Đạt; thông báo. |
| Kiểm chứng | TC-42 |

| FR-43 | Mở lại Công việc đã Hoàn tất |
| --- | --- |
| Người thực hiện | Quản lý dự án |
| Kênh | Web |
| Truy vết | QT14; BR-13; RL-07, RL-13; KS-18 |
| Mô tả | Khi phát hiện lỗi muộn hoặc có kết quả thí nghiệm không đạt ngoài hệ thống, Quản lý dự án mở lại Công việc để QC kiểm lại. |
| Đầu vào | Công việc Hoàn tất; lý do (lỗi phát hiện muộn, kết quả thí nghiệm không đạt, khác); mô tả. |
| Quá trình xử lý | (1) Bắt buộc lý do và mô tả (RL-13).<br>(2) Công việc chuyển Thi công xong; các mốc sau thi công vào hàng chờ với loại kiểm lại; QC kiểm tạo lần kiểm mới, lịch sử trước giữ nguyên.<br>(3) Công việc phụ thuộc chưa bắt đầu bị chặn lại cho đến khi Công việc này Hoàn tất lần nữa (RL-07); Công việc phụ thuộc đã bắt đầu giữ nguyên và Điều phối viên được báo để xem xét.<br>(4) Mở lại thì Công việc vẫn ghi Tổ cũ để giữ lịch sử và về Thi công xong chờ QC kiểm lại; khu vực của Công việc phải còn Điều phối viên phụ trách (FR-11), thiếu thì từ chối và báo lý do. Nếu QC kiểm lại Không đạt, Công việc chuyển Yêu cầu làm lại: Tổ cũ còn trong dự án và Hoạt động thì Tổ cũ sửa; Tổ cũ đã rút khỏi dự án hoặc Ngừng hoạt động thì Điều phối viên thu hồi và giao Tổ khác sửa (FR-21). Ví dụ: móng M3 có kết quả nén mẫu không đạt khi Tổ bê tông 2 đã rút khỏi dự án; QC kiểm lại Không đạt, Điều phối viên giao Tổ bê tông 1 xử lý. Nếu QC kiểm lại Đạt thì Điều phối viên gửi báo cáo cấp tổ thay cho Tổ bê tông 2 (FR-41) rồi xác nhận Hoàn tất.<br>(5) Dự án Đã kết thúc thì phải mở lại dự án trước (FR-09).<br>(6) Thông báo QC, Điều phối viên; Tổ trưởng chỉ được báo khi Tổ cũ còn trong dự án. |
| Đầu ra | Công việc Thi công xong (mở lại) trong hàng chờ QC; thông báo. |
| Kiểm chứng | TC-43 |

#### 3.2.16 QT15 Báo cáo, thống kê và truy vết

Chủ trì: Quản lý dự án (toàn dự án), Điều phối viên (khu vực phụ trách), QC (chất lượng), Tổ trưởng (Tổ của mình).

Kích hoạt: mở màn hình báo cáo hoặc cần truy ngược một sự việc.

Kết quả: số liệu khớp bản ghi gốc, truy được từ kết luận xuống từng thao tác.

Quy tắc chung cho FR-44–FR-50: người dùng chỉ thấy dữ liệu trong phạm vi quyền (RL-19); dữ liệu chưa nhập hiển thị là chưa có, không tự điền; Công việc Đã hủy không tính vào tỷ lệ tiến độ và PPC.

| FR-44 | Bảng tổng quan dự án |
| --- | --- |
| Người thực hiện | Quản lý dự án, Điều phối viên, QC |
| Kênh | Web, Mobile |
| Truy vết | QT15; BR-14; RL-19; KS-19, KS-23 |
| Mô tả | Một màn hình cho biết tình hình dự án trong ngày. |
| Đầu vào | Dự án; hạng mục hoặc khu vực (mặc định của Điều phối viên là khu vực phụ trách). |
| Quá trình xử lý | (1) Tổng hợp: số Công việc theo trạng thái; tỷ lệ Công việc Hoàn tất theo khu vực; Công việc quá hạn; vướng mắc đang mở theo cấp và số quá hạn; hàng chờ QC và thời gian chờ lâu nhất; tỷ lệ Đạt ở lần kiểm đầu của tuần.<br>(2) Mỗi số liệu mở được danh sách Công việc tạo nên nó (FR-48).<br>(3) Số liệu tính từ dữ liệu hiện có tại thời điểm mở. |
| Đầu ra | Bảng tổng quan. |
| Kiểm chứng | TC-44 |

| FR-45 | Báo cáo tiến độ |
| --- | --- |
| Người thực hiện | Quản lý dự án, Điều phối viên |
| Kênh | Web |
| Truy vết | QT15; BR-08, BR-14; RL-15; KS-10, KS-23 |
| Mô tả | Báo cáo ngày, tuần, tháng về tiến độ, tự tổng hợp từ dữ liệu đã ghi. |
| Đầu vào | Khoảng thời gian; khu vực, Tổ, Loại công việc. |
| Quá trình xử lý | (1) Báo cáo ngày: Công việc có hoạt động trong ngày, tiến độ, nhật ký, vướng mắc phát sinh, lần kiểm.<br>(2) Báo cáo tuần, tháng: số Công việc theo trạng thái; số Thi công xong đúng hạn và trễ hạn theo hạn hiệu lực (RL-15); PPC từng tuần.<br>(3) PPC = số Công việc có hạn trong tuần đạt Thi công xong đúng hạn ÷ tổng số Công việc có hạn trong tuần, theo định nghĩa ở mục tiêu MT-05 của BRD. Hạn dùng để tính là hạn hiệu lực tại đầu tuần (Công việc lập trong tuần lấy hạn lúc lập) cộng số ngày Tạm dừng trong tuần, lấy từ lịch sử đổi hạn (FR-34); đổi hạn trong tuần không làm đổi PPC của tuần đó. Thi công xong tính theo lần báo đầu tiên không bị rút lại. |
| Đầu ra | Báo cáo tiến độ ngày, tuần, tháng. |
| Kiểm chứng | TC-45 |

| FR-46 | Báo cáo chất lượng |
| --- | --- |
| Người thực hiện | Quản lý dự án, QC, Điều phối viên |
| Kênh | Web |
| Truy vết | QT15; BR-11, BR-14; RL-18; KS-13, KS-17, KS-19 |
| Mô tả | Số liệu chất lượng theo Tổ và Loại công việc để tìm nguyên nhân và dặn lại Tổ. |
| Đầu vào | Khoảng thời gian; Tổ, Loại công việc, khu vực; loại mốc (trước, sau thi công). |
| Quá trình xử lý | (1) Tỷ lệ Đạt ở lần kiểm đầu = số mốc Đạt ngay lần kiểm đầu ÷ số mốc đã kiểm ít nhất một lần.<br>(2) Số lần làm lại = số lần kiểm Không đạt, tính cho Tổ thực hiện tại thời điểm kiểm; lần Không đạt có vướng mắc nguyên nhân ngoài Tổ đã được Điều phối viên hoặc Quản lý dự án xác nhận và đã đóng (FR-29) được tách riêng, không tính cho Tổ (RL-18).<br>(3) Thời gian chờ kiểm trung bình và lớn nhất.<br>(4) Danh sách lần Không đạt kèm tiêu chí lỗi, mở được ảnh.<br>(5) Số liệu theo tuần. |
| Đầu ra | Báo cáo chất lượng. |
| Kiểm chứng | TC-46 |

| FR-47 | Báo cáo vướng mắc |
| --- | --- |
| Người thực hiện | Quản lý dự án, Điều phối viên |
| Kênh | Web |
| Truy vết | QT15; BR-09, BR-14; RL-16; KS-11 |
| Mô tả | Số liệu vướng mắc làm căn cứ xác định nguyên nhân chậm. |
| Đầu vào | Khoảng thời gian; loại, cấp, trạng thái, khu vực, Tổ. |
| Quá trình xử lý | (1) Số vướng mắc theo loại, cấp, trạng thái.<br>(2) Thời gian xử lý từ Mới đến Đã đóng: trung bình, lớn nhất.<br>(3) Danh sách đang mở quá hạn, số lần chuyển cấp.<br>(4) Vướng mắc theo Công việc trễ hạn. |
| Đầu ra | Báo cáo vướng mắc. |
| Kiểm chứng | TC-47 |

| FR-48 | Truy vết Công việc |
| --- | --- |
| Người thực hiện | Quản lý dự án, Điều phối viên, QC; Tổ trưởng (Công việc của Tổ) |
| Kênh | Web; Mobile (Tổ trưởng) |
| Truy vết | QT15; BR-15; RL-19; CT-04; KS-12, KS-15, KS-16, KS-19 |
| Mô tả | Từ một số liệu hoặc một Công việc, lần xuống người giao, Tổ, người kiểm, thời điểm, kết quả từng lần kiểm, ảnh, vướng mắc và điều chỉnh. |
| Đầu vào | Mã hoặc bộ lọc Công việc; số liệu được chọn ở FR-44–FR-47. |
| Quá trình xử lý | (1) Từ số liệu mở danh sách Công việc tạo nên số đó.<br>(2) Từ Công việc hiển thị dòng thời gian: lập, giao và thu hồi Tổ, tiếp nhận, checklist và ngoại lệ, bắt đầu, tiến độ, nhật ký, Thi công xong, các lần kiểm và ảnh, vướng mắc, báo cáo cấp tổ, Hoàn tất, mở lại, điều chỉnh; mỗi mục có người, thời điểm, lý do.<br>(3) Dữ liệu của người đã bị khóa tài khoản hoặc Tổ đã rút vẫn hiển thị đủ (RL-19). |
| Đầu ra | Dòng thời gian truy vết của Công việc. |
| Kiểm chứng | TC-48 |

| FR-49 | Xem lịch sử thay đổi |
| --- | --- |
| Người thực hiện | Quản lý dự án, Điều phối viên; Quản trị viên (dữ liệu cấp công ty) |
| Kênh | Web |
| Truy vết | QT15; BR-15; RL-14, RL-19; KS-12 |
| Mô tả | Xem nhật ký truy vết của một đối tượng: ai đổi gì, lúc nào, vì sao. |
| Đầu vào | Đối tượng (Công việc, vướng mắc, danh mục, Tổ, tài khoản…); bộ lọc người, khoảng ngày, loại thao tác. |
| Quá trình xử lý | (1) Hiển thị các dòng nhật ký (FR-52): người, vai trò, thao tác, giá trị cũ và mới, thời điểm, lý do.<br>(2) Chỉ xem, không sửa, không xóa. |
| Đầu ra | Lịch sử thay đổi của đối tượng. |
| Kiểm chứng | TC-49 |

| FR-50 | Xuất báo cáo |
| --- | --- |
| Người thực hiện | Quản lý dự án, Điều phối viên, QC |
| Kênh | Web |
| Truy vết | QT15; BR-14, BR-15; RL-19; CT-04; KS-19 |
| Mô tả | Xuất số liệu ra Excel và phiếu kết quả kiểm ra PDF. |
| Đầu vào | Báo cáo đang xem (FR-44–FR-47, nhật ký ngày) hoặc một lần kiểm; định dạng. |
| Quá trình xử lý | (1) Excel cho danh sách và số liệu, đúng phạm vi lọc đang xem.<br>(2) PDF cho phiếu kết quả của một lần kiểm: Công việc, mốc, tiêu chí và kết quả, mô tả lỗi, ảnh, người kiểm, thời điểm, mã lần kiểm.<br>(3) Mỗi file ghi người xuất, thời điểm xuất; file là bản sao, bản gốc là bản ghi trong hệ thống.<br>(4) Chỉ xuất dữ liệu trong phạm vi quyền (RL-19). |
| Đầu ra | File Excel hoặc PDF. |
| Kiểm chứng | TC-50 |

#### 3.2.17 Dịch vụ dùng chung

Ba dịch vụ chạy kèm mọi quy trình, không có người chủ trì riêng.

| FR-51 | Thông báo |
| --- | --- |
| Người thực hiện | Hệ thống (tự động); người nhận xem thông báo |
| Kênh | Web (trong ứng dụng); Mobile (đẩy và trong ứng dụng) |
| Truy vết | BR-16; RL-16; KS-01, KS-11, KS-12, KS-13, KS-23 |
| Mô tả | Báo ngay cho người liên quan khi có sự kiện, theo bảng sự kiện dưới đây. |
| Đầu vào | Sự kiện do các FR phát sinh. |
| Quá trình xử lý | (1) Mỗi sự kiện tạo thông báo trong ứng dụng cho người nhận theo vai trò hiệu lực tại thời điểm gửi; sự kiện cần người nhận hành động thì đẩy thêm lên Mobile.<br>(2) Thông báo không đổi trạng thái Công việc (BR-16).<br>(3) Mở thông báo đi thẳng tới đối tượng; đánh dấu đã đọc.<br>(4) Đẩy không tới (tắt quyền, mất sóng) thì thông báo vẫn nằm trong danh sách trong ứng dụng. |
| Đầu ra | Thông báo trong ứng dụng; thông báo đẩy. |
| Kiểm chứng | TC-51 |

| Sự kiện | Người nhận | Đẩy lên Mobile |
| --- | --- | --- |
| Công việc được giao, bị thu hồi | Tổ trưởng | Có |
| Chờ tiếp nhận quá thời gian | Tổ trưởng; người giao | Có |
| Công việc được tiếp nhận; Bắt đầu | Người giao; Điều phối viên phụ trách | Không |
| Yêu cầu xem xét mới; quá thời gian chờ xét | Điều phối viên phụ trách; Quản lý dự án (khi quá thời gian) | Có |
| Kết quả xét yêu cầu xem xét | Tổ trưởng | Có |
| Xin ngoại lệ; kết quả duyệt | Quản lý dự án, Điều phối viên phụ trách; người xin | Có |
| Yêu cầu kiểm mốc, Thi công xong, rút lại Thi công xong, yêu cầu kiểm bổ sung; chờ kiểm quá ngưỡng | QC; Điều phối viên phụ trách | Có với QC |
| Kết quả kiểm | Tổ trưởng; Điều phối viên phụ trách | Có với Tổ trưởng |
| Không đạt lặp lại đến ngưỡng | Điều phối viên phụ trách; Quản lý dự án | Có |
| Công việc Đạt (nhắc báo cáo cấp tổ); yêu cầu xem lại | Tổ trưởng | Có |
| Báo cáo cấp tổ đã gửi | Điều phối viên phụ trách | Có |
| Hoàn tất | Tổ trưởng | Không |
| Việc tiền nhiệm đã đủ để bắt đầu | Tổ trưởng của Công việc phụ thuộc | Có |
| Vướng mắc mới, chuyển cấp, chuyển người xử lý khi mất quyền (mục 3.6.2), quá thời gian; người ghi nhận chưa đồng ý | Người xử lý (khi chuyển cấp: cả người xử lý cũ) | Có |
| Vướng mắc được nhận xử lý | Người ghi nhận | Không |
| Vướng mắc Đã xử lý; chờ xác nhận quá thời gian | Người ghi nhận | Có |
| Vướng mắc có chặn Công việc đã đóng | Tổ trưởng | Có |
| Đổi lịch, hạn, nội dung; tạm dừng, tiếp tục | Tổ trưởng; QC nếu Công việc đang chờ kiểm | Có |
| Hủy; mở lại | Tổ trưởng; Điều phối viên phụ trách; QC; Điều phối viên phụ trách Công việc phụ thuộc | Có |
| Sắp đến hạn, quá hạn | Điều phối viên phụ trách; Tổ trưởng | Có |
| Danh mục chờ ban hành; kết quả ban hành | Quản lý dự án; QC | Không |
| Đổi Tổ trưởng | Tổ trưởng mới; Điều phối viên có Công việc mở của Tổ | Không |
| Khóa tài khoản đang giữ việc | Quản lý dự án của dự án liên quan | Không |
| Dữ liệu gửi lại không áp dụng được chuyển trạng thái | Người ghi; Điều phối viên phụ trách | Có |

| FR-52 | Ghi nhật ký truy vết tự động |
| --- | --- |
| Người thực hiện | Hệ thống (tự động) |
| Kênh | Không có màn hình riêng; xem ở FR-49 |
| Truy vết | BR-15; RL-10, RL-14, RL-19; CT-04; KS-12, KS-19 |
| Mô tả | Ghi lại mọi thay đổi dữ liệu để truy được ai đổi gì, lúc nào, vì sao. |
| Đầu vào | Mọi thao tác tạo, sửa, chuyển trạng thái của mọi FR. |
| Quá trình xử lý | (1) Mỗi thao tác ghi một dòng: người, vai trò, thời điểm máy chủ nhận, thời điểm ghi trên máy (khi ghi lúc mất kết nối), đối tượng, giá trị cũ và mới, lý do.<br>(2) Nhật ký chỉ thêm, không sửa, không xóa, kể cả với Quản trị viên.<br>(3) Không ghi nội dung mật khẩu. |
| Đầu ra | Dòng nhật ký truy vết. |
| Kiểm chứng | TC-52 |

| FR-53 | Ghi nhận khi tạm mất kết nối và gửi lại |
| --- | --- |
| Người thực hiện | Tổ trưởng, QC |
| Kênh | Mobile |
| Truy vết | BR-17; RL-10; KS-20 |
| Mô tả | Ở vị trí sóng yếu cục bộ, Tổ trưởng và QC vẫn ghi được bốn loại thông tin; dữ liệu được gửi khi có kết nối lại, không mất, không trùng. |
| Đầu vào | Cập nhật tiến độ kèm nhật ký (FR-26, FR-27); báo Thi công xong và báo đã khắc phục (FR-28, FR-39); vướng mắc (FR-29); kết quả kiểm kèm ảnh (FR-38). |
| Quá trình xử lý | (1) Mất kết nối: ứng dụng báo rõ; chỉ bốn loại trên ghi được, các thao tác khác (giao việc, bắt đầu, duyệt, điều chỉnh, báo cáo) báo cần kết nối.<br>(2) Dữ liệu lưu trên máy kèm thời điểm ghi và mã duy nhất; hiển thị số mục chờ gửi; dữ liệu còn sau khi tắt ứng dụng hoặc tắt máy.<br>(3) Có kết nối lại: tự gửi theo thứ tự ghi; máy chủ dùng mã duy nhất để không tạo trùng; chỉ xóa khỏi máy khi máy chủ xác nhận đã nhận.<br>(4) Máy chủ kiểm lại quyền và trạng thái: chuyển đổi còn hợp lệ thì áp dụng; không còn hợp lệ (Công việc đã tạm dừng, thu hồi, hủy, hoặc đã có kết quả khác) thì vẫn lưu dữ liệu (lần kiểm, vướng mắc, tiến độ, nhật ký), giữ nguyên trạng thái và báo người ghi cùng Điều phối viên phụ trách.<br>(5) Trường hợp riêng: kết quả kiểm của Công việc đang Tạm dừng được giữ để áp dụng khi tiếp tục (FR-35); vướng mắc do người đã mất quyền trên Công việc ghi được lưu ở cấp Điều phối, quyền của người ghi chuyển theo mục 3.6.2; tài khoản bị khóa khi máy còn dữ liệu chờ gửi thì máy chủ vẫn nhận các mục ghi trước thời điểm khóa và xử lý như dữ liệu không còn quyền ở (4).<br>(6) Đăng xuất khi còn dữ liệu chờ gửi thì cảnh báo (FR-01). |
| Đầu ra | Dữ liệu đã gửi; thông báo khi không áp dụng được. |
| Kiểm chứng | TC-53 |

### 3.3 Yêu cầu phi chức năng

Yêu cầu phi chức năng được nhóm theo các đặc tính chất lượng sản phẩm của ISO/IEC 25010. Đặc tính phù hợp chức năng đã được đặc tả ở mục 3.2; đặc tính tương thích không có yêu cầu riêng vì hệ thống không tích hợp với phần mềm khác. Mỗi yêu cầu dẫn từ mục tiêu MT, ràng buộc CT hoặc yêu cầu BR của BRD, đo được và có một mã kiểm chứng ở mục 4: mã kiểm chứng của NFR-nn là TC-(53 + nn).

#### 3.3.1 Hiệu năng

| Mã | Yêu cầu | Truy vết |
| --- | --- | --- |
| NFR-01 | 95% thao tác xem và lưu phản hồi trong tối đa 2 giây với mạng di động 4G bình thường; báo cáo phạm vi một dự án hiển thị trong tối đa 5 giây; đo với quy mô dữ liệu theo giả định AS-11. | MT-07, MT-16; AS-11 |
| NFR-02 | Hệ thống xét các điều kiện nhắc và cảnh báo (quá hạn, chờ tiếp nhận, chờ xét, chờ kiểm, vướng mắc quá thời gian) với chu kỳ không quá 15 phút; Công việc quá hạn hiển thị cho Quản lý dự án ngay trong ngày quá hạn. | MT-04, MT-09; BR-09, BR-10; KS-11, KS-23 |
| NFR-03 | Thông báo đẩy được chuyển đến dịch vụ thông báo của hệ điều hành trong tối đa 1 phút kể từ khi sự kiện xảy ra, với ít nhất 95% thông báo. | BR-16; KS-01, KS-13 |
| NFR-04 | Ảnh kiểm được nén trên máy trước khi gửi, mỗi ảnh không quá 1 MB và vẫn nhìn rõ chi tiết lỗi khi phóng to. | BR-11, BR-17; KS-15, KS-20 |

#### 3.3.2 Khả dụng

| Mã | Yêu cầu | Truy vết |
| --- | --- | --- |
| NFR-05 | Điểm SUS trung bình của mỗi vai trò từ 70 trở lên, không vai trò nào dưới 68, đo sau 4 tuần chạy thử. | MT-16; KS-21 |
| NFR-06 | Trên Mobile, từ danh sách Công việc, Tổ trưởng hoàn thành mỗi thao tác Tiếp nhận, Bắt đầu, Cập nhật tiến độ, Báo Thi công xong trong không quá 3 lần chạm, không tính nhập ghi chú. | BR-08; AS-05; KS-21 |
| NFR-07 | Toàn bộ giao diện, thông báo và báo cáo bằng tiếng Việt; tên trạng thái, vai trò dùng đúng thuật ngữ ở mục 1.4, phân biệt rõ Thi công xong, Đạt, Đã báo cáo cấp tổ, Hoàn tất. | BR-13; RL-09; KS-14 |
| NFR-08 | Mobile dùng được ngoài trời và bằng một tay: cỡ chữ nội dung từ 16 sp, vùng chạm của nút từ 48 × 48 dp, độ tương phản chữ và nền từ 4,5:1. | AS-02; KS-21 |
| NFR-09 | Mỗi thông báo từ chối nêu rõ lý do và việc cần làm, ví dụ liệt kê từng điều kiện còn thiếu khi Bắt đầu bị từ chối, hoặc các mục còn mở khi kết thúc dự án bị từ chối. | BR-07; RL-07; KS-08 |

#### 3.3.3 Tin cậy

| Mã | Yêu cầu | Truy vết |
| --- | --- | --- |
| NFR-10 | Mọi thao tác ghi khi mất kết nối thuộc FR-53 được gửi đủ, không trùng khi có kết nối lại; dữ liệu chờ gửi được giữ trên máy ít nhất 7 ngày, kể cả khi tắt máy. Thời gian theo giờ Việt Nam, máy chủ là nguồn thời gian chuẩn; dữ liệu ghi khi mất kết nối giữ cả thời điểm ghi trên máy và thời điểm máy chủ nhận. | MT-02; BR-15, BR-17; CT-04; KS-20 |
| NFR-11 | Cơ sở dữ liệu và ảnh được sao lưu tự động hằng ngày, giữ ít nhất 30 bản gần nhất; khôi phục được toàn bộ từ bản sao lưu gần nhất. | BR-15; CT-04 |

#### 3.3.4 Bảo mật

| Mã | Yêu cầu | Truy vết |
| --- | --- | --- |
| NFR-12 | Mật khẩu từ 8 ký tự, có cả chữ và số; lưu dạng băm có muối; tạm khóa đăng nhập 15 phút sau 5 lần sai liên tiếp. Phiên Web hết hạn sau 8 giờ không thao tác; phiên Mobile giữ đăng nhập đến khi đăng xuất hoặc bị khóa, để Tổ trưởng không phải đăng nhập lại tại hiện trường. | BR-01, BR-08; KS-21, KS-22 |
| NFR-13 | Mọi kết nối giữa ứng dụng và máy chủ được mã hóa (HTTPS). | CT-02; MT-15 |
| NFR-14 | Quyền được kiểm ở máy chủ cho mọi yêu cầu (FR-04); khóa tài khoản, kết thúc vai trò, Tổ rút khỏi dự án có hiệu lực ngay với cả phiên đang mở. | BR-01; RL-19; MT-15; KS-22 |
| NFR-15 | Chỉ thu thập dữ liệu cá nhân nêu ở mục 3.4; thông tin liên hệ của người dùng chỉ hiển thị cho người cùng dự án và Quản trị viên. | CT-02; MT-15 |
| NFR-16 | Không chức năng nào, kể cả của Quản trị viên, sửa hoặc xóa được lần kiểm, kết quả tiêu chí, ảnh kiểm, nhật ký và nhật ký truy vết (tính toàn vẹn). | CT-04; RL-10; MT-12; KS-16 |

#### 3.3.5 Bảo trì

| Mã | Yêu cầu | Truy vết |
| --- | --- | --- |
| NFR-17 | Loại công việc, danh mục chất lượng và ngưỡng được thay đổi bằng chức năng của hệ thống (FR-13–FR-15), không cần sửa mã nguồn. | BR-04; KS-07 |

#### 3.3.6 Khả chuyển

| Mã | Yêu cầu | Truy vết |
| --- | --- | --- |
| NFR-18 | Mobile chạy trên Android 10 và iOS 15 trở lên; Web chạy trên phiên bản hiện hành của Chrome, Edge, Firefox, màn hình rộng từ 1.366 px. | AS-02 |

### 3.4 Yêu cầu về cơ sở dữ liệu logic

Hệ thống lưu 32 thực thể DATA-01–DATA-32, nhóm vào 10 kho dữ liệu D1–D10 dùng trong DFD. Bảng dưới chỉ ở mức yêu cầu (thực thể, thuộc tính chính, quan hệ); kiểu dữ liệu từng trường thuộc tài liệu thiết kế.

| Kho | Mã | Thực thể | Thuộc tính chính | Quan hệ, ràng buộc |
| --- | --- | --- | --- | --- |
| D1 Tài khoản và quyền | DATA-01 | Tài khoản | Họ tên, số điện thoại (tên đăng nhập), email, chức danh, là Quản trị viên, trạng thái (Hoạt động, Đã khóa), lý do khóa, mật khẩu dạng băm, cờ mật khẩu tạm, số lần đăng nhập sai liên tiếp | Số điện thoại duy nhất; không xóa |
| D1 | DATA-07 | Thành viên dự án | Dự án, tài khoản, vai trò (Quản lý dự án, Điều phối viên, QC), từ ngày, đến ngày | N–N giữa DATA-01 và DATA-04; mỗi dự án ít nhất một Quản lý dự án hiệu lực; dự án Đang thực hiện có ít nhất một QC hiệu lực |
| D1 | DATA-08 | Khu vực phụ trách | Thành viên dự án (Điều phối viên), khu vực | N–N giữa DATA-07 và DATA-06 |
| D2 Tổ | DATA-02 | Tổ | Mã, tên, nghề, trạng thái (Hoạt động, Ngừng hoạt động), ghi chú | Mã duy nhất; không xóa |
| D2 | DATA-03 | Thành viên Tổ | Tổ, họ tên, vai trò (Tổ trưởng, Công nhân), tài khoản (với Tổ trưởng), từ ngày, đến ngày, ghi chú | 1 Tổ – N dòng; Tổ Hoạt động có đúng một dòng Tổ trưởng hiệu lực tại một thời điểm (RL-03); không xóa |
| D3 Dự án | DATA-04 | Dự án | Mã, tên, địa điểm, chủ đầu tư, ngày bắt đầu và kết thúc dự kiến, trạng thái (Đang chuẩn bị, Đang thực hiện, Tạm dừng, Đã kết thúc), mô tả | Mã duy nhất |
| D3 | DATA-05 | Hạng mục | Dự án, mã, tên, đang dùng | 1 Dự án – N Hạng mục; mã duy nhất trong dự án |
| D3 | DATA-06 | Khu vực | Hạng mục, mã, tên, mô tả vị trí, đang dùng | 1 Hạng mục – N Khu vực; mã duy nhất trong hạng mục |
| D3 | DATA-09 | Tổ tham gia dự án | Dự án, Tổ, ngày vào, ngày rút, lý do rút | N–N giữa DATA-02 và DATA-04, theo đợt |
| D3 | DATA-15 | Cấu hình ngưỡng | Dự án, sáu ngưỡng của FR-15 | 1–1 với DATA-04 |
| D4 Danh mục chất lượng | DATA-10 | Loại công việc | Dự án, mã, tên, nghề phù hợp, đang dùng | 1 Dự án – N Loại công việc |
| D4 | DATA-11 | Phiên bản danh mục | Loại công việc, số phiên bản, trạng thái (Nháp, Chờ ban hành, Hiệu lực, Hết hiệu lực), người soạn, người và ngày ban hành, ghi chú thay đổi | 1 Loại công việc – N phiên bản, tối đa một Hiệu lực; phiên bản đã ban hành không sửa (RL-06) |
| D4 | DATA-12 | Mục checklist | Phiên bản, nhóm (sáu nhóm), nội dung, bắt buộc | 1 Phiên bản – N mục |
| D4 | DATA-13 | Mốc kiểm | Phiên bản, tên, thời điểm (trước, sau thi công) | 1 Phiên bản – N mốc; ít nhất một mốc sau thi công |
| D4 | DATA-14 | Tiêu chí kiểm | Mốc kiểm, nội dung, cách kiểm hoặc dung sai | 1 Mốc – N tiêu chí (ít nhất một) |
| D5 Công việc | DATA-16 | Công việc | Mã, khu vực, Loại công việc, phiên bản danh mục, tên, nội dung, ngày bắt đầu dự kiến, hạn, khối lượng, đơn vị, yêu cầu kỹ thuật, tài liệu tham chiếu, trạng thái, bước tiến độ và khối lượng cộng dồn hiện tại, người lập | Thuộc một khu vực và một Loại công việc (RL-01); gắn một phiên bản danh mục |
| D5 | DATA-17 | Quan hệ tiền nhiệm | Công việc, việc tiền nhiệm | N–N tự liên kết giữa Công việc cùng dự án; không tạo vòng |
| D5 | DATA-18 | Phân công Tổ | Công việc, Tổ, người và thời điểm giao, người và thời điểm tiếp nhận, thời điểm và lý do thu hồi | 1 Công việc – N phân công, tối đa một phân công hiệu lực (RL-01) |
| D5 | DATA-19 | Kết quả checklist | Công việc, mục checklist, kết quả (Đạt, Chưa đạt), được miễn, người ghi, thời điểm, ghi chú | 1 Công việc – N kết quả, mỗi mục một giá trị hiện hành |
| D5 | DATA-22 | Cập nhật tiến độ | Công việc, bước tiến độ, khối lượng trong ngày, người, thời điểm ghi, thời điểm nhận, mã gửi từ máy | 1 Công việc – N cập nhật |
| D5 | DATA-23 | Nhật ký | Công việc, ngày, nội dung, số người làm, người ghi, thời điểm, dòng được đính chính, mã gửi từ máy | 1 Công việc – N dòng; không sửa, không xóa |
| D5 | DATA-28 | Báo cáo cấp tổ | Công việc, lần gửi, tóm tắt (điền sẵn từ dữ liệu Công việc), tồn đọng, người gửi, thời điểm; lý do yêu cầu xem lại | 1 Công việc – N lần gửi |
| D5 | DATA-30 | Lịch sử trạng thái | Công việc, từ trạng thái, đến trạng thái, người, thời điểm, lý do | 1 Công việc – N dòng; dùng tính hạn hiệu lực, PPC, truy vết |
| D6 Yêu cầu và ngoại lệ | DATA-20 | Yêu cầu xem xét | Công việc, người gửi, lý do, đề xuất, trạng thái (Chờ xét, Đã xét, Đã rút), quyết định, phản hồi, người xét, thời điểm, lý do rút | 1 Công việc – N yêu cầu, tối đa một Chờ xét |
| D6 | DATA-21 | Ngoại lệ điều kiện bắt đầu | Công việc, người xin, điều kiện xin miễn, lý do, rủi ro, biện pháp, trạng thái (Chờ duyệt, Đã duyệt, Không duyệt, Đã rút, Hết hiệu lực), người duyệt, thời điểm, ý kiến, lý do rút hoặc hết hiệu lực | 1 Công việc – N ngoại lệ; không chứa mục an toàn bắt buộc và mốc kiểm (RL-08) |
| D7 Kiểm tra | DATA-24 | Yêu cầu kiểm | Công việc, mốc kiểm, loại (trước thi công, sau thi công, kiểm lại), người tạo, ghi chú, thời điểm vào hàng chờ, trạng thái (Đang chờ, Tạm rời, Đã kiểm, Đã rút), lý do rút | 1 Công việc – N yêu cầu |
| D7 | DATA-25 | Lần kiểm | Yêu cầu kiểm, Công việc, Tổ thực hiện tại thời điểm kiểm, mốc, người kiểm, thời điểm ghi, thời điểm nhận, kết luận (Đạt, Không đạt), nhận xét, lần kiểm trước, mã gửi từ máy | Không sửa, không xóa (RL-10); liên kết lần trước của cùng mốc |
| D7 | DATA-26 | Kết quả tiêu chí | Lần kiểm, tiêu chí, kết quả, mô tả lỗi | 1 Lần kiểm – N kết quả; không sửa |
| D7 | DATA-27 | Ảnh kiểm | Lần kiểm, kết quả tiêu chí (nếu gắn), tệp ảnh, thời điểm chụp, người chụp | 1 Lần kiểm – N ảnh; người chụp là QC (RL-11); không xóa |
| D8 Vướng mắc | DATA-29 | Vướng mắc | Công việc, Tổ tại thời điểm ghi, loại, cấp, nội dung, có chặn, mục checklist hoặc lần kiểm liên quan, người ghi nhận, người xử lý hiện tại, số lần chuyển cấp, nguyên nhân ngoài Tổ (Có, Không), trạng thái, cách giải quyết, thời điểm từng trạng thái, mã gửi từ máy | 1 Công việc – N vướng mắc; không xóa |
| D9 Thông báo | DATA-31 | Thông báo | Người nhận, sự kiện, đối tượng, nội dung, đã đẩy, đã đọc, thời điểm | 1 Tài khoản – N thông báo |
| D10 Nhật ký truy vết | DATA-32 | Dòng nhật ký truy vết | Người, vai trò, thao tác, đối tượng, giá trị cũ và mới, lý do, thời điểm máy chủ, thời điểm ghi trên máy | Chỉ thêm, không sửa, không xóa (FR-52) |

Yêu cầu chung về dữ liệu:

- **Không xóa dữ liệu nghiệp vụ đã phát sinh** khi khóa tài khoản, đổi quyền, Tổ rút khỏi dự án hay kết thúc hiệu lực thành viên (RL-19). Chỉ Công việc Chưa phân tổ chưa từng giao, hạng mục, khu vực và Loại công việc chưa có Công việc mới được xóa. Dữ liệu của dự án Đã kết thúc vẫn tra cứu được và không bị xóa tự động; thời hạn lưu trữ theo quy định lưu trữ hồ sơ công trình (BR-15).
- **Hồ sơ tự kiểm toàn vẹn:** DATA-25, DATA-26, DATA-27 không có thao tác sửa hoặc xóa qua bất kỳ chức năng nào (CT-04).
- **Dữ liệu cá nhân tối thiểu:** dữ liệu cá nhân trong DATA-01 chỉ gồm họ tên, số điện thoại, email, chức danh; DATA-03 chỉ gồm họ tên và ghi chú phân biệt; không lưu số căn cước, địa chỉ (CT-02).
- **Mã gửi từ máy** trên DATA-22, DATA-23, DATA-25, DATA-29 và các chuyển trạng thái ghi khi mất kết nối là duy nhất, dùng để không tạo bản trùng khi gửi lại (FR-53).

### 3.5 Ràng buộc thiết kế

Thiết kế phải tuân theo các ràng buộc CT-01–CT-06 của BRD và phạm vi hệ thống (mục 1.2); bảng dưới nêu điều mỗi ràng buộc đòi hỏi ở thiết kế. Công nghệ cụ thể do nhóm phát triển chọn, ghi trong tài liệu thiết kế.

| Nguồn | Yêu cầu đối với thiết kế |
| --- | --- |
| Phạm vi hệ thống; MT-01 | Hệ thống gồm ứng dụng Web và ứng dụng Mobile dùng chung một máy chủ và một cơ sở dữ liệu; chức năng của từng kênh theo mục 1.3.3. |
| CT-01; RL-12 | Đạt và Hoàn tất là kết quả tự kiểm nội bộ. Hệ thống không ghi chữ ký, kết luận nghiệm thu của tư vấn giám sát; giao diện, báo cáo và phiếu PDF không gọi kết quả trong hệ thống là nghiệm thu. |
| CT-02 | Thu thập dữ liệu cá nhân tối thiểu (mục 3.4); quyền truy cập giới hạn theo dự án và thu hồi khi người dùng rời dự án (NFR-14, NFR-15). |
| CT-03 | Mục bắt buộc thuộc nhóm an toàn không có đường miễn; Công việc không bắt đầu khi mục đó chưa đạt (FR-24, FR-25). Giấy phép làm việc an toàn và báo cáo tai nạn không thuộc hệ thống. |
| CT-04 | Hồ sơ tự kiểm nhận biết được trạng thái kiểm của từng Công việc, truy được nguồn gốc và không bị sửa đè (FR-38, FR-52, NFR-16). |
| CT-05 | Phân quyền theo phân cấp của ban chỉ huy: Quản lý dự án duyệt ngoại lệ, hủy và mở lại Công việc; Điều phối viên giao việc và điều chỉnh trong khu vực phụ trách (FR-04, FR-11). |
| CT-06; RL-20 | Chỉ quản lý Công việc do các Tổ của VINACON thực hiện; chỗ giao với thầu phụ kết cấu thép và nhà thầu cơ điện chỉ là mục checklist hoặc vướng mắc. |
| Phạm vi BRD | Không tích hợp phần mềm kế toán, nhân sự hay phần mềm lập tiến độ khác. |

### 3.6 Thông tin bổ trợ

#### 3.6.1 Chuyển trạng thái Công việc

Công việc có 11 trạng thái và chỉ đổi trạng thái qua 17 chuyển đổi dưới đây. Dữ liệu ghi khi mất kết nối giữ thời điểm ghi; nếu lúc gửi lên chuyển đổi không còn hợp lệ thì dữ liệu (tiến độ, nhật ký, vướng mắc, lần kiểm) vẫn được lưu, trạng thái giữ nguyên và người liên quan được báo; riêng kết quả kiểm gửi lên khi Công việc đang Tạm dừng được áp dụng khi tiếp tục (FR-35, FR-53). Mỗi chuyển đổi ghi người thực hiện, thời điểm và lý do nếu có (FR-52).

| # | Từ | Thao tác | Đến | Người thực hiện | Điều kiện | FR |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | (chưa có) | Lập Công việc | Chưa phân tổ | Điều phối viên | Dự án Đang thực hiện; Loại công việc có danh mục hiệu lực | FR-16 |
| 2 | Chưa phân tổ | Giao cho Tổ | Chờ Tổ trưởng tổ chức thực hiện | Điều phối viên | Dự án Đang thực hiện; Tổ đang thuộc dự án và Hoạt động | FR-18 |
| 3 | Chờ Tổ trưởng tổ chức thực hiện | Tiếp nhận | Đã tiếp nhận | Tổ trưởng | Là Tổ trưởng hiệu lực của Tổ được giao | FR-19 |
| 4 | Chờ Tổ trưởng tổ chức thực hiện, Đã tiếp nhận, Đang thực hiện, Yêu cầu làm lại | Thu hồi khỏi Tổ (đổi Tổ, Tổ rời dự án) | Chưa phân tổ (giao Tổ mới theo dòng 2) | Điều phối viên | Bắt buộc lý do; lịch sử Tổ cũ, các lần kiểm đã có giữ nguyên; không thu hồi khi đang Thi công xong hoặc từ Đạt trở đi | FR-21 |
| 5 | Đã tiếp nhận | Bắt đầu | Đang thực hiện | Tổ trưởng | Mọi mục bắt buộc đạt hoặc được miễn có duyệt; mọi việc tiền nhiệm Hoàn tất, hoặc được miễn có duyệt và không đang Yêu cầu làm lại; kết quả mới nhất của mọi mốc kiểm trước thi công là Đạt (RL-07, RL-08, CT-03) | FR-25 |
| 6 | Đang thực hiện | Báo Thi công xong | Thi công xong | Tổ trưởng | — | FR-28 |
| 7 | Thi công xong | Rút lại (bấm nhầm) | Trạng thái ngay trước khi báo (Đang thực hiện hoặc Yêu cầu làm lại) | Tổ trưởng | QC chưa ghi lần kiểm nào sau lần báo này; không áp dụng cho Thi công xong do mở lại (dòng 14) | FR-28 |
| 8 | Thi công xong | Ghi lần kiểm Đạt | Đạt | QC | Mọi mốc kiểm sau thi công có kết quả mới nhất là Đạt và không còn mốc nào trong hàng chờ; còn mốc chưa kiểm thì giữ Thi công xong | FR-38 |
| 9 | Thi công xong, Đạt, Đã báo cáo cấp tổ | Ghi lần kiểm Không đạt | Yêu cầu làm lại | QC | Lần kiểm có mục lỗi, mô tả, ít nhất một ảnh (RL-11). Từ Đạt hoặc Đã báo cáo cấp tổ: chỉ khi lần kiểm bổ sung (FR-42) Không đạt | FR-38 |
| 10 | Yêu cầu làm lại | Báo đã khắc phục, Thi công xong | Thi công xong | Tổ trưởng | — | FR-39 |
| 11 | Đạt | Gửi báo cáo cấp tổ | Đã báo cáo cấp tổ | Tổ trưởng; Điều phối viên gửi thay khi Công việc mở lại mà Tổ cũ không còn (FR-43) | — | FR-41 |
| 12 | Đã báo cáo cấp tổ | Yêu cầu xem lại | Đạt | Điều phối viên | Bắt buộc lý do | FR-42 |
| 13 | Đã báo cáo cấp tổ | Xác nhận Hoàn tất | Hoàn tất | Điều phối viên | Không còn vướng mắc chưa đóng gắn Công việc (RL-17) và không còn yêu cầu kiểm bổ sung chưa có kết quả; không tự xác nhận việc của mình (RL-05) | FR-42 |
| 14 | Hoàn tất | Mở lại | Thi công xong (vào hàng chờ QC) | Quản lý dự án | Bắt buộc lý do; QC kiểm lại, lần kiểm mới được tạo, lịch sử giữ nguyên (RL-13); Công việc phụ thuộc chưa bắt đầu bị chặn lại; khu vực còn Điều phối viên phụ trách; vẫn ghi Tổ cũ, kiểm lại Không đạt mà Tổ cũ không còn thì thu hồi theo dòng 4, kiểm lại Đạt mà Tổ cũ không còn thì Điều phối viên gửi báo cáo cấp tổ thay (dòng 11) | FR-43 |
| 15 | Chờ Tổ trưởng tổ chức thực hiện, Đã tiếp nhận, Đang thực hiện, Thi công xong, Yêu cầu làm lại | Tạm dừng | Tạm dừng | Điều phối viên | Bắt buộc lý do; thời gian dừng không tính vào trễ hạn (RL-15) | FR-35 |
| 16 | Tạm dừng | Tiếp tục | Trạng thái ngay trước khi dừng; kết quả kiểm gửi lên trong lúc dừng được áp dụng ngay sau đó (dòng 8, 9) | Điều phối viên | — | FR-35 |
| 17 | Mọi trạng thái trừ Hoàn tất và Đã hủy | Hủy | Đã hủy | Quản lý dự án | Bắt buộc lý do; lịch sử và các lần kiểm giữ nguyên (RL-14); báo Điều phối viên các Công việc phụ thuộc để khai báo lại việc tiền nhiệm (FR-17) | FR-36 |

Quy ước:

- **Kết quả kiểm và trạng thái là hai thứ khác nhau.** Đạt, Không đạt là kết quả của một lần kiểm; Đạt, Yêu cầu làm lại là trạng thái của Công việc và chỉ do mốc kiểm sau thi công quyết định.
- **Mốc kiểm trước thi công không đổi trạng thái.** Kết quả của nó chỉ mở hoặc chặn thao tác Bắt đầu; Không đạt thì Tổ khắc phục và yêu cầu kiểm lại, Công việc vẫn ở Đã tiếp nhận (RL-07).

#### 3.6.2 Chuyển trạng thái vướng mắc

Vướng mắc có 4 trạng thái và 5 chuyển đổi. Ghi nhận hay đóng vướng mắc không tự đổi trạng thái hay phân công của Công việc (RL-16).

| # | Từ | Thao tác | Đến | Người thực hiện | Điều kiện | FR |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | (chưa có) | Ghi nhận | Mới | Tổ trưởng, QC, Điều phối viên | Gắn với một Công việc; hệ thống tự xác định người xử lý theo cấp | FR-29 |
| 2 | Mới | Nhận xử lý | Đang xử lý | Người xử lý | — | FR-30 |
| 3 | Mới, Đang xử lý | Ghi cách giải quyết | Đã xử lý | Người xử lý | Bắt buộc nội dung giải quyết | FR-31 |
| 4 | Đã xử lý | Xác nhận đóng | Đã đóng | Người ghi nhận | Tự xác nhận khi người xử lý cũng là người ghi nhận | FR-31 |
| 5 | Đã xử lý | Chưa đồng ý | Đang xử lý | Người ghi nhận | Bắt buộc lý do | FR-31 |

Quá thời gian xử lý (FR-15), vướng mắc Mới hoặc Đang xử lý được nhắc và chuyển lên cấp trên; trạng thái giữ nguyên, chỉ người xử lý thay đổi (FR-32); vướng mắc Đã xử lý chờ quá thời gian đó thì nhắc người ghi nhận. Khi người ghi nhận hoặc người xử lý mất quyền trên Công việc (hết vai trò, bị khóa tài khoản, Công việc bị thu hồi khỏi Tổ, Tổ rút khỏi dự án), quyền của họ trên vướng mắc chuyển theo bảng dưới; quy tắc này dùng chung cho FR-21, FR-30, FR-31 và FR-53.

| Người mất quyền | Quyền chuyển cho |
| --- | --- |
| Tổ trưởng | Tổ trưởng hiện tại của Tổ, nếu Tổ còn giữ Công việc, còn trong dự án và Tổ trưởng có tài khoản Hoạt động; nếu không thì Điều phối viên phụ trách khu vực của Công việc (khu vực chưa có ai phụ trách thì Quản lý dự án) |
| QC | Các QC của dự án |
| Điều phối viên | Điều phối viên phụ trách khu vực của Công việc; khu vực chưa có ai phụ trách thì Quản lý dự án, cho đến khi được phân người mới (FR-11) |
| Quản lý dự án | Quản lý dự án hiện tại của dự án |

#### 3.6.3 Danh mục mẫu

Danh mục mẫu dưới đây lấy từ dự án chạy thử Nhà xưởng sản xuất Khu A, dùng làm dữ liệu cấu hình ban đầu và dữ liệu kiểm thử (BR-03, BR-04).

**a) Cấu trúc dự án mẫu**

| Hạng mục | Khu vực | Ghi chú |
| --- | --- | --- |
| Nhà xưởng | Khu 1 (trục 1–5); Khu 2 (trục 6–9); Khu 3 (trục 10–13) | Khung thép tiền chế 48 m × 96 m; Khu 1 có 15 móng khung chính, Khu 2 và Khu 3 mỗi khu 12 móng; nền mỗi khu chia 4–6 ô đổ. |
| Nhà văn phòng | Tầng 1; Tầng 2; Mái | Khung bê tông cốt thép 2 tầng, khoảng 720 m² sàn. |
| Hạ tầng ngoài nhà | Bể nước chữa cháy và nhà bơm; Trạm biến áp; Đường, sân, bãi xe | Chỉ gồm phần xây dựng; thiết bị cơ điện thuộc nhà thầu khác. |

**b) Loại công việc mẫu**

| Mã | Tên | Nghề của Tổ |
| --- | --- | --- |
| LCV-01 | Đào hố móng | Đất và máy |
| LCV-02 | Cốt thép móng | Cốt thép |
| LCV-03 | Cốp pha móng | Cốp pha |
| LCV-04 | Đổ bê tông móng | Bê tông |
| LCV-05 | Lấp đất hố móng | Đất và máy |
| LCV-06 | Đổ bê tông nền | Bê tông |
| LCV-07 | Xây tường | Nề |
| LCV-08 | Trát tường | Nề |

**c) Checklist điều kiện bắt đầu mẫu**

Mục ghi (bắt buộc) phải đạt, hoặc được miễn có duyệt, trước khi Công việc được bắt đầu; mục an toàn bắt buộc không được miễn.

| Nhóm | Cốt thép móng (LCV-02) | Đổ bê tông móng (LCV-04) | Xây tường (LCV-07) |
| --- | --- | --- | --- |
| Mặt bằng | Khu móng không bị tổ khác chiếm | Khu vực đổ và đường cho xe bê tông không bị chiếm | Khu vực xây không bị tổ khác chiếm |
| Vật tư | Lô thép đã được chấp thuận chủng loại, nghiệm thu đầu vào và có kết quả kéo, uốn đạt (bắt buộc); bu lông neo và dưỡng định vị đã có tại công trường | Cấp phối đúng mác đã được chấp thuận (bắt buộc); đơn bê tông đã đặt, trạm trộn đã xác nhận giờ giao | Gạch đúng mẫu đã được chấp thuận (bắt buộc); vật tư xây đã về đủ cho phạm vi Công việc |
| Nhân lực | Tổ cốt thép đủ người | Tổ bê tông đủ người để đổ liên tục hết đợt | Tổ nề đủ người |
| Việc tiền nhiệm | Hố móng của khu đã được nghiệm thu (bắt buộc) | Cốt thép, cốp pha, bu lông neo của khu đã được nghiệm thu (bắt buộc); chi tiết chờ của nhà thầu cơ điện (dây tiếp địa) đã được đặt và xác nhận (bắt buộc) | Dầm hoặc sàn đỡ tường đã được nghiệm thu và đã tháo cốp pha (bắt buộc) |
| Tài liệu | Bản vẽ móng hiệu lực đã phát cho Tổ, bản cũ đã thu hồi (bắt buộc) | Bản vẽ móng hiệu lực và vị trí mạch ngừng cho phép đã phổ biến cho Tổ (bắt buộc) | Bản vẽ kiến trúc hiệu lực, có vị trí và kích thước lỗ cửa (bắt buộc) |
| An toàn | Hố đào có rào chắn (bắt buộc) | Hố đào có rào chắn (bắt buộc) | Giàn giáo, sàn thao tác khi xây trên cao đã được kiểm tra (bắt buộc) |

**d) Mốc kiểm và tiêu chí mẫu**

Mốc trước thi công là điểm dừng nội bộ: Công việc chỉ bắt đầu khi QC kết luận Đạt. Mốc sau thi công được kiểm sau khi Tổ trưởng báo Thi công xong. Mốc kiểm chỉ gồm nội dung QC kiểm được tại hiện trường, không gồm thí nghiệm mẫu, nghiệm thu với tư vấn giám sát và việc nội bộ của thầu phụ thép, nhà thầu cơ điện.

| Loại công việc | Mốc kiểm | Thời điểm | Tiêu chí |
| --- | --- | --- | --- |
| Cốt thép móng | Kiểm cốt thép và bu lông neo | Sau thi công | (1) Chủng loại, số thanh, khoảng cách thép và đai cổ móng đúng bản vẽ hiệu lực; ghi số phiên bản bản vẽ đã đối chiếu. (2) Đủ con kê; mối nối, buộc thép chắc chắn; thép sạch. (3) Bu lông neo đúng tọa độ, cao độ theo số đo trắc đạc. (4) Kiểm từng móng trong khu, không kiểm xác suất. |
| Đổ bê tông móng | Kiểm trước khi đổ | Trước thi công | (1) Hố móng và lòng cốp pha sạch, không đọng nước. (2) Cốp pha kín, chắc, không hở chân. (3) Cốt thép, con kê, bu lông neo không bị xê dịch so với lần kiểm trước. |
| Đổ bê tông móng | Kiểm sau khi đổ | Sau thi công | (1) Bu lông neo đo lại sau khi đổ vẫn đúng vị trí. (2) Phiếu giao và độ sụt của từng xe đạt (đúng mác, trong thời gian vận chuyển cho phép); có ghi vị trí đổ của từng xe. (3) Bê tông được che phủ, giữ ẩm để bảo dưỡng. |
| Xây tường | Kiểm tường xây | Sau thi công | (1) Vị trí, kích thước tường và lỗ cửa đúng bản vẽ hiệu lực. (2) Lanh tô đặt đủ ở các lỗ cửa có lanh tô theo thiết kế. (3) Tường phẳng, kín, không có lỗi nhìn thấy. (4) Gạch đúng mẫu đã được chấp thuận. |

Tiêu chí có số đo (vị trí bu lông neo, khoảng cách thép, độ phẳng tường) áp dụng dung sai theo thiết kế và tiêu chuẩn của dự án.

## 4. Kiểm chứng

Mỗi yêu cầu có một mã kiểm chứng: TC-01–TC-53 cho FR-01–FR-53, TC-54–TC-71 cho NFR-01–NFR-18. Mỗi quy tắc RL-01–RL-20 có ít nhất một tình huống vi phạm trong các tiêu chí dưới đây; chương kiểm thử dùng lại đúng các mã này. Một BR đạt khi mọi TC nối với BR đó ở mục 5.3 đạt; theo tiêu chí thành công của BRD, mọi BR mức Cao và ít nhất 80% tổng số BR phải đạt. Phương pháp: Kiểm tra (xem tài liệu, giao diện, cấu trúc dữ liệu), Phân tích (đối chiếu số liệu tính tay), Trình diễn (chạy cho người dùng xem), Thử nghiệm (chạy kịch bản có kết quả mong đợi hoặc có đo).

| Mã | Yêu cầu | Phương pháp | Tiêu chí đạt |
| --- | --- | --- | --- |
| TC-01 | FR-01 | Thử nghiệm | Đăng nhập đúng thì chỉ thấy dự án được phân công; sai mật khẩu bị từ chối với thông báo chung; tài khoản Đã khóa bị từ chối; mật khẩu tạm buộc đổi; đăng xuất khi còn dữ liệu chờ gửi có cảnh báo. |
| TC-02 | FR-02 | Thử nghiệm | Tạo tài khoản trùng số điện thoại bị từ chối; khóa tài khoản đang là Tổ trưởng hiển thị Tổ, dự án đang giữ, vẫn khóa được và phân công không đổi; không có thao tác xóa; dữ liệu cũ của tài khoản vẫn còn (RL-19). |
| TC-03 | FR-03 | Thử nghiệm | Mật khẩu hiện tại sai hoặc mật khẩu mới yếu bị từ chối; đặt lại tạo mật khẩu tạm và buộc đổi ở lần đăng nhập sau; nhật ký không chứa mật khẩu. |
| TC-04 | FR-04 | Thử nghiệm | Tổ trưởng không xem được Công việc của Tổ khác; người ngoài dự án không xem được dữ liệu dự án; Điều phối viên không giao được Công việc ngoài khu vực phụ trách; người vừa là Tổ trưởng vừa là QC không ghi được lần kiểm cho Công việc của Tổ mình (RL-05); hệ thống không có vai trò Công nhân (RL-04). |
| TC-05 | FR-05 | Thử nghiệm | Mã Tổ trùng hoặc thiếu Tổ trưởng bị từ chối; Ngừng hoạt động Tổ còn Công việc mở bị từ chối kèm số Công việc theo dự án; Tổ Ngừng hoạt động không chọn được vào dự án; chỉ Quản trị viên quản lý Danh mục nghề trên Web; tên bắt buộc, tối đa 50 ký tự và trùng bị báo tại ô nhập; sửa tên cập nhật theo khóa ngoại; xóa nghề chưa dùng được, nghề đang dùng hiển thị số Tổ và Loại công việc; thêm nghề từ biểu mẫu Tạo Tổ giữ dữ liệu và chọn sẵn nghề mới. |
| TC-06 | FR-06 | Thử nghiệm | Tổ trưởng thêm, bấm Nghỉ rồi Quay lại cùng người; hệ thống giữ nguyên một dòng và mã dòng, đặt ngày hiệu lực mới; Tổ trưởng không sửa được thành viên Tổ khác; đến ngày trước từ ngày bị từ chối; không có thao tác xóa; thành phần Tổ tại một ngày đúng với các dòng hiệu lực (RL-03). |
| TC-07 | FR-07 | Thử nghiệm | Sau khi đổi, Tổ có đúng một Tổ trưởng hiệu lực; Tổ trưởng mới thao tác được Công việc của Tổ, Tổ trưởng cũ không còn; trạng thái Công việc không đổi; chọn tài khoản Đã khóa bị từ chối (RL-03). |
| TC-08 | FR-08 | Thử nghiệm | Lọc theo nghề, trạng thái đúng; hồ sơ Tổ có số liệu chất lượng; chi tiết Công việc của dự án ngoài phạm vi không hiển thị (RL-19). |
| TC-09 | FR-09 | Thử nghiệm | Quản trị viên tạo dự án và chỉ định Quản lý dự án; mã trùng bị từ chối; không lập được Công việc khi dự án Đang chuẩn bị hoặc Tạm dừng; kết thúc dự án còn Công việc mở hoặc vướng mắc chưa đóng bị từ chối kèm danh sách; dự án Đã kết thúc chỉ xem được; mở lại thiếu lý do bị từ chối. |
| TC-10 | FR-10 | Thử nghiệm | Mã khu vực trùng trong hạng mục bị từ chối; xóa khu vực đã có Công việc bị từ chối; khu vực ngừng dùng không chọn được khi lập Công việc mới. |
| TC-11 | FR-11 | Thử nghiệm | Một người giữ được hai vai trò; kết thúc Quản lý dự án duy nhất bị từ chối; kết thúc Điều phối viên duy nhất của khu vực có Công việc mở bị từ chối; Quản trị viên thay được Quản lý dự án; kết thúc QC duy nhất của dự án Đang thực hiện bị từ chối; khu vực có Điều phối viên duy nhất bị khóa tài khoản không lập được Công việc. |
| TC-12 | FR-12 | Thử nghiệm | Chọn Tổ đã trong dự án bị từ chối; Tổ được chọn thì Tổ trưởng thấy dự án; rút Tổ còn Công việc mở bị từ chối kèm danh sách; rút xong dữ liệu cũ vẫn tra cứu được (RL-19). |
| TC-13 | FR-13 | Thử nghiệm | Mã trùng bị từ chối; Loại công việc chưa có danh mục Hiệu lực không chọn được khi lập Công việc; sao chép từ dự án khác tạo bản nháp đúng nội dung và mã. |
| TC-14 | FR-14 | Thử nghiệm | Gửi danh mục không có mốc sau thi công bị từ chối; ban hành làm bản cũ Hết hiệu lực; Công việc lập trước giữ phiên bản cũ, Công việc lập sau dùng phiên bản mới (RL-06); chỉ Quản lý dự án ban hành được; bản có mục thời tiết trong checklist bị trả về Nháp kèm lý do (RL-20). |
| TC-15 | FR-15 | Thử nghiệm | Giá trị âm hoặc bằng 0 bị từ chối; dự án chưa cấu hình dùng mặc định; đổi ngưỡng Không đạt thành 2 thì cảnh báo xuất hiện ở lần Không đạt thứ hai. |
| TC-16 | FR-16 | Thử nghiệm | Lập Công việc ngoài khu vực phụ trách hoặc hạn trước ngày bắt đầu bị từ chối; khối lượng nếu có phải dương, tối đa hai chữ số thập phân, đơn vị thuộc danh sách và cặp khối lượng–đơn vị phải cùng có hoặc cùng trống; Công việc mới ở Chưa phân tổ và gắn phiên bản danh mục hiệu lực; nhân bản sang 3 khu vực tạo 3 Công việc không có Tổ, không có việc tiền nhiệm; Công việc chưa từng giao xóa được, đã từng giao thì không xóa được (RL-01, RL-06). |
| TC-17 | FR-17 | Thử nghiệm | Khai báo vòng A chờ B, B chờ C, C chờ A bị từ chối; không sửa được việc tiền nhiệm khi Công việc đã Đang thực hiện; việc tiền nhiệm Đã hủy được đánh dấu. |
| TC-18 | FR-18 | Thử nghiệm | Chỉ chọn được Tổ đang thuộc dự án và Hoạt động; mỗi Công việc chỉ có một Tổ hiệu lực; giao xong Công việc ở Chờ Tổ trưởng tổ chức thực hiện và Tổ trưởng nhận thông báo đẩy (RL-01). |
| TC-19 | FR-19 | Thử nghiệm | Tổ trưởng xem được tiêu chí kiểm trước khi tiếp nhận; tiếp nhận ghi người và giờ; không có thao tác từ chối; quá thời gian chờ tiếp nhận thì có nhắc (RL-02). |
| TC-20 | FR-20 | Thử nghiệm | Gửi yêu cầu xem xét không đổi Tổ và trạng thái Công việc; gửi yêu cầu thứ hai khi đang có yêu cầu chờ, hoặc gửi khi Công việc Thi công xong, bị từ chối; quá thời gian chờ xét thì nhắc Điều phối viên và báo Quản lý dự án (RL-02). |
| TC-21 | FR-21 | Thử nghiệm | Thu hồi đưa Công việc về Chưa phân tổ và giao được Tổ khác; thu hồi Công việc Thi công xong bị từ chối; lịch sử Tổ cũ và lần kiểm giữ nguyên; quyết định thiếu lý do bị từ chối (RL-14); khi thu hồi, yêu cầu xem xét, ngoại lệ và yêu cầu kiểm đang chờ tự chuyển Đã rút, vướng mắc cấp Trong Tổ chuyển sang cấp Điều phối và Điều phối viên phụ trách xác nhận đóng được; kết quả checklist về Chưa đạt, mốc trước thi công đã Đạt giữ nguyên; ngoại lệ đã duyệt chuyển Hết hiệu lực (RL-16). |
| TC-22 | FR-22 | Thử nghiệm | Ghi được kết quả từng mục theo sáu nhóm; mục bắt buộc Chưa đạt hiện lời mời ghi vướng mắc; danh mục mẫu không có mục thời tiết, máy móc (RL-20). |
| TC-23 | FR-23 | Thử nghiệm | Yêu cầu vào hàng chờ QC; kết quả mốc trước thi công không đổi trạng thái Công việc; gửi trùng khi đang có yêu cầu chờ bị từ chối (RL-07). |
| TC-24 | FR-24 | Thử nghiệm | Chọn mục an toàn bắt buộc hoặc mốc kiểm để xin miễn bị từ chối; chỉ Quản lý dự án duyệt được; ngoại lệ đã duyệt có người duyệt, thời điểm, lý do (RL-08); xin miễn việc tiền nhiệm chưa Thi công xong hoặc đang Yêu cầu làm lại bị từ chối (RL-07). |
| TC-25 | FR-25 | Thử nghiệm | Bắt đầu bị từ chối và liệt kê đủ điều kiện thiếu trong ba trường hợp: còn mục bắt buộc chưa đạt; việc tiền nhiệm chưa Hoàn tất (kể cả đang Yêu cầu làm lại); mốc trước thi công chưa Đạt. Có ngoại lệ đã duyệt cho mục không thuộc an toàn thì bắt đầu được; việc tiền nhiệm đã được miễn chuyển sang Yêu cầu làm lại thì Bắt đầu bị từ chối (RL-07, RL-08). |
| TC-26 | FR-26 | Thử nghiệm | Cập nhật bước 50% có và không kèm khối lượng đều lưu lịch sử; khối lượng chỉ nhập khi có dự kiến, dương và tối đa hai chữ số thập phân; các lần nhập cộng dồn; vượt dự kiến cần xác nhận, một lần nhập lớn hơn dự kiến cần xác nhận lần hai; không tự chuyển sang Thi công xong; cập nhật ngoại tuyến khi Công việc đã đổi trạng thái được lưu không áp dụng và báo Tổ trưởng. |
| TC-27 | FR-27 | Thử nghiệm | Nhật ký lưu người, thời điểm; không sửa, không xóa được; Tổ trưởng không đính kèm được ảnh (RL-11); dòng chữ nhập trên màn hình cập nhật tiến độ (FR-26) được lưu thành một dòng nhật ký. |
| TC-28 | FR-28 | Thử nghiệm | Thi công xong đưa các mốc sau thi công vào hàng chờ và báo QC; rút lại được khi QC chưa ghi kết quả, bị từ chối khi đã có lần kiểm; rút lại thì QC nhận thông báo; Công việc về Thi công xong do mở lại không rút lại được; không có đường từ Đang thực hiện sang Đạt hay Hoàn tất (RL-09). |
| TC-29 | FR-29 | Thử nghiệm | Ghi vướng mắc không đổi trạng thái và Tổ của Công việc; người xử lý đúng theo cấp; lần Không đạt chỉ được tách khỏi số liệu của Tổ khi vướng mắc gắn với nó được Điều phối viên hoặc Quản lý dự án đánh dấu nguyên nhân ngoài Tổ và đã đóng; Tổ trưởng không đánh dấu được; cấp xử lý được chọn sẵn đúng theo người ghi và đổi được; khu vực không còn Điều phối viên phụ trách thì vướng mắc cấp Điều phối về Quản lý dự án (RL-16, RL-18). |
| TC-30 | FR-30 | Thử nghiệm | Nhận xử lý chuyển Đang xử lý; chuyển cấp đổi người xử lý và giữ trạng thái; người xử lý mất quyền trên Công việc thì người nhận quyền theo mục 3.6.2 nhận thông báo và thao tác được. |
| TC-31 | FR-31 | Thử nghiệm | Người xử lý không tự đóng được, trừ khi cũng là người ghi nhận; người ghi nhận chưa đồng ý mà không ghi lý do bị từ chối; Công việc còn vướng mắc chưa đóng không xác nhận Hoàn tất được (RL-16, RL-17). |
| TC-32 | FR-32 | Thử nghiệm | Với ngưỡng 1 giờ, vướng mắc Mới quá 1 giờ được chuyển lên cấp trên và có thông báo trong chu kỳ xét kế tiếp; vướng mắc Đã xử lý quá hạn thì nhắc người ghi nhận (RL-16). |
| TC-33 | FR-33 | Thử nghiệm | Công việc qua hạn chưa Thi công xong được đánh dấu quá hạn trong ngày; Công việc tạm dừng 3 ngày có hạn hiệu lực lùi 3 ngày và không bị tính trễ (RL-15); Công việc chờ QC kiểm quá ngưỡng hiển thị Cần chú ý trên bảng theo dõi. |
| TC-34 | FR-34 | Thử nghiệm | Đổi hạn thiếu lý do bị từ chối; giá trị cũ, mới được lưu; Tổ trưởng nhận thông báo đẩy; khối lượng/đơn vị phải khớp danh sách; đổi đơn vị bị từ chối sau lần cập nhật tiến độ đầu tiên; đổi Loại công việc sau khi giao bị từ chối (RL-14). |
| TC-35 | FR-35 | Thử nghiệm | Tạm dừng thiếu lý do bị từ chối; trong khi Tạm dừng không báo Thi công xong được; tiếp tục về đúng trạng thái trước; Công việc đang chờ kiểm tạm rời hàng chờ khi dừng và trở lại khi tiếp tục; kết quả kiểm gửi lên trong lúc dừng được áp dụng khi tiếp tục (RL-14, RL-15). |
| TC-36 | FR-36 | Thử nghiệm | Điều phối viên không hủy được; Quản lý dự án hủy Công việc đã có lần kiểm thì lần kiểm vẫn còn; hủy Công việc Hoàn tất bị từ chối; Công việc phụ thuộc được liệt kê; yêu cầu xem xét và ngoại lệ đang chờ tự chuyển Đã rút (RL-14). |
| TC-37 | FR-37 | Thử nghiệm | Hàng chờ có đủ yêu cầu trước thi công, sau thi công và kiểm lại, sắp theo thời gian chờ; chờ quá ngưỡng thì nhắc QC; thời gian chờ được lưu (MT-10). |
| TC-38 | FR-38 | Thử nghiệm | Một tiêu chí Không đạt thì kết luận Không đạt; Không đạt thiếu mô tả hoặc ảnh bị từ chối; không có thao tác sửa, xóa lần kiểm; mốc sau thi công Không đạt chuyển Yêu cầu làm lại, mọi mốc Đạt và không còn mốc trong hàng chờ thì chuyển Đạt; mốc trước thi công không đổi trạng thái; ứng dụng của Tổ trưởng không có chức năng chụp ảnh (RL-07, RL-10, RL-11). |
| TC-39 | FR-39 | Thử nghiệm | Tổ trưởng xem được lỗi và ảnh; báo đã khắc phục đưa mốc vào hàng chờ kiểm lại; lần kiểm lại là bản ghi mới liên kết lần trước, lần cũ giữ nguyên (RL-10). |
| TC-40 | FR-40 | Thử nghiệm | Không đạt 3 lần liên tiếp cùng mốc thì Điều phối viên và Quản lý dự án nhận cảnh báo; có lần Đạt thì đếm lại (RL-18). |
| TC-41 | FR-41 | Thử nghiệm | Màn hình báo cáo hiển thị tóm tắt điền sẵn đúng dữ liệu của Công việc; chọn không tồn đọng rồi Gửi là gửi được; gửi báo cáo có tóm tắt bị xóa trống bị từ chối; báo cáo chỉ gửi được khi Công việc Đạt; gửi xong Công việc ở Đã báo cáo cấp tổ (RL-09). |
| TC-42 | FR-42 | Thử nghiệm | Xác nhận khi còn vướng mắc mở bị từ chối; Tổ trưởng của Tổ thực hiện không xác nhận được; xác nhận xong Công việc phụ thuộc bắt đầu được; yêu cầu xem lại đưa về Đạt; còn yêu cầu kiểm bổ sung chưa có kết quả thì không xác nhận được; kiểm bổ sung Không đạt đưa Công việc về Yêu cầu làm lại (RL-05, RL-09, RL-17). |
| TC-43 | FR-43 | Thử nghiệm | Chỉ Quản lý dự án mở lại được; thiếu lý do bị từ chối; Công việc về Thi công xong, vào hàng chờ và chỉ chuyển Đạt khi mọi mốc kiểm lại đã Đạt; lần kiểm cũ giữ nguyên; Công việc phụ thuộc chưa bắt đầu bị chặn lại; mở lại được Công việc của Tổ đã rút khỏi dự án, kiểm lại Không đạt thì Điều phối viên thu hồi và giao được Tổ khác, kiểm lại Đạt thì Điều phối viên gửi được báo cáo cấp tổ thay (RL-13). |
| TC-44 | FR-44 | Trình diễn | Số liệu trên bảng tổng quan khớp số đếm trực tiếp từ dữ liệu thử; mỗi số mở được danh sách Công việc tương ứng. |
| TC-45 | FR-45 | Phân tích | Với 10 Công việc có hạn trong tuần, 7 Thi công xong đúng hạn, PPC hiển thị 70%; Công việc Đã hủy không tính; thời gian tạm dừng không tính trễ; đổi hạn một Công việc giữa tuần không làm đổi PPC của tuần đó (RL-15, MT-05). |
| TC-46 | FR-46 | Phân tích | Tỷ lệ Đạt ở lần kiểm đầu và số lần làm lại theo Tổ khớp tính tay trên dữ liệu thử; lần Không đạt có vướng mắc nguyên nhân ngoài Tổ đã được Điều phối viên hoặc Quản lý dự án xác nhận và đã đóng thì không tính cho Tổ (RL-18, MT-13). |
| TC-47 | FR-47 | Phân tích | Số vướng mắc theo loại, cấp, trạng thái và thời gian xử lý trung bình khớp tính tay trên dữ liệu thử. |
| TC-48 | FR-48 | Trình diễn | Với Công việc Hoàn tất chọn ngẫu nhiên, truy được người giao, Tổ, người kiểm, thời điểm, ảnh, vướng mắc, lịch sử thay đổi ngay trong hệ thống; dữ liệu của tài khoản đã khóa vẫn hiển thị (MT-14, RL-19). |
| TC-49 | FR-49 | Thử nghiệm | Lịch sử của một Công việc có đủ các lần đổi hạn, thu hồi, hủy với giá trị cũ, mới, lý do; không có thao tác sửa, xóa (RL-14). |
| TC-50 | FR-50 | Thử nghiệm | File Excel đúng phạm vi lọc; phiếu PDF có mã lần kiểm, ảnh, người kiểm, thời điểm xuất và không ghi kết quả là nghiệm thu (RL-12); người ngoài dự án không xuất được (RL-19). |
| TC-51 | FR-51 | Thử nghiệm | Mỗi sự kiện trong bảng sự kiện tạo thông báo đúng người nhận; sự kiện cần hành động có thông báo đẩy; thông báo không đổi trạng thái Công việc; tắt quyền đẩy thì thông báo vẫn có trong ứng dụng. |
| TC-52 | FR-52 | Kiểm tra, Thử nghiệm | Mỗi thao tác ghi một dòng nhật ký đủ trường; không có chức năng hay giao diện lập trình nào sửa, xóa nhật ký, kể cả với Quản trị viên. |
| TC-53 | FR-53 | Thử nghiệm | Ở chế độ máy bay, ghi tiến độ, Thi công xong, vướng mắc và một lần kiểm kèm 3 ảnh; tắt và mở lại ứng dụng; bật mạng thì cả bốn được gửi đúng một lần; Công việc đã bị Tạm dừng trong lúc mất mạng thì Thi công xong không áp dụng, dữ liệu vẫn lưu và có thông báo (MT-02). |
| TC-54 | NFR-01 | Thử nghiệm (đo) | Đo trên 4G với dữ liệu mẫu theo quy mô AS-11: 95% thao tác không quá 2 giây, báo cáo không quá 5 giây. |
| TC-55 | NFR-02 | Thử nghiệm | Tạo Công việc quá hạn và vướng mắc quá thời gian: cảnh báo xuất hiện trong vòng 15 phút (MT-04, MT-09). |
| TC-56 | NFR-03 | Thử nghiệm (đo) | 95% mẫu có thời gian từ sự kiện đến khi chuyển sang dịch vụ đẩy không quá 1 phút. |
| TC-57 | NFR-04 | Thử nghiệm | Ảnh 12 MP sau nén không quá 1 MB và vẫn đọc được chi tiết khi phóng to. |
| TC-58 | NFR-05 | Phân tích | Phiếu SUS sau 4 tuần chạy thử: trung bình mỗi vai trò từ 70, không vai trò nào dưới 68. |
| TC-59 | NFR-06 | Trình diễn | Đếm số lần chạm của bốn thao tác của Tổ trưởng: mỗi thao tác không quá 3. |
| TC-60 | NFR-07 | Kiểm tra | Rà toàn bộ màn hình và thông báo: không còn chữ tiếng Anh ngoài từ viết tắt ở mục 1.4; tên trạng thái, vai trò đúng mục 1.4. |
| TC-61 | NFR-08 | Kiểm tra | Đo cỡ chữ, vùng chạm, độ tương phản trên các màn hình Mobile: đạt ngưỡng của NFR-08. |
| TC-62 | NFR-09 | Kiểm tra | Các thông báo từ chối của FR-09, FR-25, FR-42 nêu lý do và việc cần làm. |
| TC-63 | NFR-10 | Thử nghiệm | Giữ dữ liệu chờ gửi 7 ngày ở chế độ máy bay, có khởi động lại máy; bật mạng thì gửi đủ, không trùng; bản ghi có cả thời điểm ghi trên máy và thời điểm máy chủ nhận, đúng giờ Việt Nam (MT-02). |
| TC-64 | NFR-11 | Trình diễn | Khôi phục cơ sở dữ liệu và ảnh từ bản sao lưu gần nhất: dữ liệu đúng đến thời điểm sao lưu; có đủ các bản sao lưu của những ngày trước. |
| TC-65 | NFR-12 | Thử nghiệm | Mật khẩu 7 ký tự bị từ chối; cơ sở dữ liệu không chứa mật khẩu dạng rõ; sai 5 lần liên tiếp bị tạm khóa 15 phút; phiên Web hết hạn sau 8 giờ không thao tác, phiên Mobile còn sau 8 giờ, tài khoản bị khóa thì phiên Mobile kết thúc. |
| TC-66 | NFR-13 | Kiểm tra | Mọi điểm truy cập của máy chủ chỉ nhận kết nối mã hóa. |
| TC-67 | NFR-14 | Thử nghiệm | Gọi trực tiếp giao diện lập trình bằng tài khoản không có quyền bị từ chối; khóa tài khoản đang mở phiên thì thao tác kế tiếp bị từ chối (MT-15). |
| TC-68 | NFR-15 | Kiểm tra | Cấu trúc dữ liệu chỉ có các trường cá nhân nêu ở mục 3.4. |
| TC-69 | NFR-16 | Kiểm tra, Thử nghiệm | Không có màn hình hay giao diện lập trình sửa hoặc xóa lần kiểm, ảnh, nhật ký; thử gọi trực tiếp đều bị từ chối (MT-12). |
| TC-70 | NFR-17 | Trình diễn | Thêm Loại công việc, sửa danh mục, đổi ngưỡng trên giao diện mà không triển khai lại phần mềm. |
| TC-71 | NFR-18 | Thử nghiệm | Bộ kiểm thử chính chạy đạt trên thiết bị Android 10, iOS 15 và các trình duyệt nêu ở NFR-18. |

**Kịch bản vòng đời.** Theo tiêu chí thành công của BRD, một Công việc lấy từ danh mục mẫu ở mục 3.6.3 được chạy lần lượt theo các dòng 1, 2, 3, 5, 6, 9, 10, 8, 11, 13 của bảng 3.6.1, trong đó có một lần kiểm lại (FR-39), một vướng mắc đi đủ bốn trạng thái (bảng 3.6.2) và một lần đổi hạn (FR-34); Tạm dừng, tiếp tục (dòng 15, 16) và Hủy (dòng 17) được kiểm bằng các Công việc riêng. Kịch bản đạt khi mọi chuyển đổi đúng bảng và dòng thời gian ở FR-48 hiện đủ người, thời điểm, lý do của từng bước. Các chỉ tiêu MT được đo trong chạy thử theo cách đo ghi ở BRD, số liệu lấy từ FR-44–FR-47 và nhật ký truy vết.

## 5. Phụ lục

### 5.1 Giả định và phụ thuộc

Các giả định AS-01–AS-08 của BRD vẫn áp dụng; bảng dưới bổ sung giả định và phụ thuộc phát sinh ở mức phần mềm.

| Mã | Loại | Nội dung | Ảnh hưởng nếu sai |
| --- | --- | --- | --- |
| AS-09 | Giả định | Điện thoại của Tổ trưởng và QC có camera, còn trống ít nhất 2 GB bộ nhớ và đồng bộ giờ tự động. | FR-38, FR-53, NFR-04, NFR-10 không đạt; thời điểm ghi khi mất kết nối sai. |
| AS-10 | Giả định | Mỗi người dùng có một số điện thoại riêng dùng làm tên đăng nhập. | FR-01, FR-02 phải đổi cách định danh. |
| AS-11 | Giả định | Quy mô dùng để đo hiệu năng (NFR-01), không phải giới hạn của hệ thống: 5 dự án đang thực hiện, khoảng 100 người dùng đồng thời, mỗi dự án đến 2.000 Công việc. | NFR-01 phải tính lại. |
| AS-12 | Giả định | QC của công ty cung cấp được danh mục chất lượng ban đầu cho các Loại công việc của dự án chạy thử (liên quan AS-01). | Không lập được Công việc (FR-13, FR-16) cho đến khi có danh mục. |
| DP-01 | Phụ thuộc | Dịch vụ thông báo đẩy của Android và iOS. | Thông báo đẩy chậm hoặc không tới; thông báo trong ứng dụng vẫn còn (FR-51, NFR-03). |
| DP-02 | Phụ thuộc | Hạ tầng máy chủ và kết nối Internet tại văn phòng công trường (AS-04). | Web không dùng được; Mobile chỉ ghi được bốn loại thao tác của FR-53 (NFR-01). |
| DP-03 | Phụ thuộc | Kênh phân phối ứng dụng Mobile (cửa hàng ứng dụng hoặc cài đặt nội bộ của công ty). | Chậm cập nhật phiên bản trên máy người dùng (NFR-18). |

### 5.2 Từ viết tắt

Xem mục 1.4.

### 5.3 Ma trận truy vết

Mỗi yêu cầu nghiệp vụ BR-01–BR-17 nối về phát hiện khảo sát và quy trình hiện hành, và nối tới quy trình, FR, NFR, TC đáp ứng nó. Toàn bộ KS-01–KS-24, HT01–HT11, BR-01–BR-17 và FR-01–FR-53 đều xuất hiện trong bảng.

| KS | BR | HT | QT | FR | NFR | TC |
| --- | --- | --- | --- | --- | --- | --- |
| KS-22 | BR-01 | HT01 | QT01, QT03 | FR-01–FR-04, FR-11 | NFR-12, NFR-14 | TC-01–TC-04, TC-11, TC-65, TC-67 |
| KS-05 | BR-02 | HT02 | QT02 | FR-05–FR-08 | — | TC-05–TC-08 |
| KS-05, KS-06, KS-22 | BR-03 | HT01, HT03 | QT03 | FR-09–FR-12 | — | TC-09–TC-12 |
| KS-07, KS-08, KS-09 | BR-04 | HT03, HT05 | QT04, QT06 | FR-13, FR-14, FR-19 | NFR-17 | TC-13, TC-14, TC-19, TC-70 |
| KS-01, KS-02, KS-24 | BR-05 | HT04 | QT04, QT05 | FR-13, FR-16–FR-18 | — | TC-13, TC-16–TC-18 |
| KS-01, KS-03, KS-04, KS-21 | BR-06 | HT04, HT08 | QT04, QT06, QT07, QT11 | FR-15, FR-19–FR-21, FR-34 | — | TC-15, TC-19–TC-21, TC-34 |
| KS-08, KS-09, KS-24 | BR-07 | HT05 | QT05, QT08 | FR-17, FR-22–FR-25 | NFR-09 | TC-17, TC-22–TC-25, TC-62 |
| KS-03, KS-10, KS-21 | BR-08 | HT06 | QT09, QT15 | FR-26–FR-28, FR-45 | NFR-06, NFR-12 | TC-26–TC-28, TC-45, TC-59, TC-65 |
| KS-11, KS-17 | BR-09 | HT07 | QT04, QT10, QT15 | FR-15, FR-29–FR-32, FR-47 | NFR-02 | TC-15, TC-29–TC-32, TC-47, TC-55 |
| KS-12, KS-23 | BR-10 | HT08 | QT04, QT07, QT11 | FR-15, FR-21, FR-33–FR-36 | NFR-02 | TC-15, TC-21, TC-33–TC-36, TC-55 |
| KS-09, KS-13, KS-15, KS-16 | BR-11 | HT05, HT09 | QT08, QT09, QT12, QT15 | FR-23, FR-28, FR-37, FR-38, FR-46 | NFR-04 | TC-23, TC-28, TC-37, TC-38, TC-46, TC-57 |
| KS-16, KS-17 | BR-12 | HT07, HT09 | QT04, QT13 | FR-15, FR-39, FR-40 | — | TC-15, TC-39, TC-40 |
| KS-11, KS-14, KS-18, KS-24 | BR-13 | HT10 | QT10, QT14 | FR-31, FR-41–FR-43 | NFR-07 | TC-31, TC-41–TC-43, TC-60 |
| KS-17, KS-19, KS-23 | BR-14 | HT11 | QT02, QT15 | FR-08, FR-44–FR-47, FR-50 | — | TC-08, TC-44–TC-47, TC-50 |
| KS-12, KS-15, KS-16, KS-19 | BR-15 | HT11 | QT15, dùng chung | FR-48–FR-50, FR-52 | NFR-10, NFR-11 | TC-48–TC-50, TC-52, TC-63, TC-64 |
| KS-01, KS-11, KS-12, KS-13, KS-23 | BR-16 | HT04, HT07, HT08, HT09 | QT04–QT08, QT10–QT12, dùng chung | FR-15, FR-18–FR-20, FR-23, FR-32–FR-34, FR-37, FR-51 | NFR-03 | TC-15, TC-18–TC-20, TC-23, TC-32–TC-34, TC-37, TC-51, TC-56 |
| KS-20 | BR-17 | HT06, HT07, HT09 | QT01, QT09, QT10, QT12, QT13, dùng chung | FR-01, FR-26–FR-29, FR-38, FR-39, FR-53 | NFR-04, NFR-10 | TC-01, TC-26–TC-29, TC-38, TC-39, TC-53, TC-57, TC-63 |

Các NFR không gắn riêng một BR truy về mục tiêu và ràng buộc của BRD:

| Mục tiêu, ràng buộc, giả định | NFR | TC |
| --- | --- | --- |
| MT-16; AS-02; KS-21 | NFR-05, NFR-08 | TC-58, TC-61 |
| MT-01, MT-07, MT-16; AS-02, AS-11 | NFR-01, NFR-18 | TC-54, TC-71 |
| MT-15; CT-02 | NFR-13, NFR-15 | TC-66, TC-68 |
| MT-12; CT-04 | NFR-16 | TC-69 |
