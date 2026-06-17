# Daily Evidence Log

매일 한 일을 3줄로 기록하고, 그 기록을 주간/월간 성과표로 바꾸는 로컬 웹 도구입니다.

## 사용 방법

1. `performance-tracker.html` 파일을 브라우저로 엽니다.
2. 매일 아래 항목을 짧게 기록합니다.
   - 오늘 한 일
   - 막힌 문제
   - 남길 증거
   - 알아낸 것
   - 다음 판단
3. 오른쪽 성과표에서 주간, 월간, 전체 기간을 선택합니다.
4. 생성된 Markdown 보고 초안을 복사하거나 `.md`, `.csv`, `.json`으로 내보냅니다.

## 데이터 저장

- 기록은 브라우저의 `localStorage`에 저장됩니다.
- 다른 PC나 브라우저로 옮기려면 `JSON 백업`을 누른 뒤, 새 환경에서 `JSON 가져오기`를 사용합니다.
- 브라우저 데이터를 삭제하면 기록도 사라질 수 있으니 주기적으로 JSON 백업을 권장합니다.

## 파일 구성

- `performance-tracker.html`: 앱 화면
- `performance-tracker.css`: 화면 스타일
- `performance-tracker.js`: 기록 저장, 성과표 생성, 내보내기 기능
