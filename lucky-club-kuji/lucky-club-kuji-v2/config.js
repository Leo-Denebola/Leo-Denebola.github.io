/*
 * GitHub Pages에 기본으로 나타날 행사명/등급별 상품을 설정하는 파일.
 * count 합계만큼 티켓이 생성된다 (1~120장).
 * image: "assets/prize-a.jpg"처럼 저장소 안의 상대 경로 또는 HTTPS 이미지 URL.
 * 비워 두면 기본 상품 아이콘이 표시된다.
 */
window.KUJI_DEFAULTS = {
  title: "우리들의 쿠지",
  // 제공된 기본 로고. 화면 초기 설정에서 다른 이미지로 변경할 수 있음.
  logo: "assets/kuji-logo.webp",
  prizes: [
    { grade: "A", name: "스페셜 선물", count: 1, image: "" },
    { grade: "B", name: "럭키 선물", count: 2, image: "" },
    { grade: "C", name: "미니 굿즈", count: 5, image: "" },
    { grade: "D", name: "간식 세트", count: 10, image: "" },
    { grade: "E", name: "달콤한 간식", count: 12, image: "" },
    { grade: "F", name: "참가 선물", count: 18, image: "" }
  ]
};
