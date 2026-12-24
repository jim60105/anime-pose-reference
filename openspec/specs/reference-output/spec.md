# reference-output Specification

## Purpose

區分供修姿檢查的四視圖與正式控制圖，確保後者共用相機、解析度和可追溯的關節投影。用於檢查姿勢結構、重現視角並對接繪圖工作流程。

## Requirements

### Requirement: 試姿輸出
preview SHALL 僅產生 debug_sheet.png 與 report.json。

#### Scenario: 構圖檢查
- **WHEN** 主相機裁切人物
- **THEN** 報告包含裁切、佔比、3D 關節與警告，並顯示主視、正面、角色右側與 45 度俯視

### Requirement: 正式參考圖
render SHALL 以同一相機與解析度提供三點光源彩圖、黑白剪影、線性深度、視角法線、骨架與部位圖。

#### Scenario: 資料輸出
- **WHEN** 執行 render
- **THEN** 遮罩只有黑白，深度前景由遠至近映射至 0.15 到 1，背景黑，法線朝相機為正 Z

#### Scenario: 關節投影
- **WHEN** 完整手指骨架遭遮擋
- **THEN** keypoints.json 保留身體與雙手各 21 個投影點，openpose.png 使用同一組座標
