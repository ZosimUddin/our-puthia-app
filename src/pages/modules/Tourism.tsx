import React from 'react';
import { ServiceDirectoryTemplate } from '../../components/common/MasterServiceTemplate/ServiceDirectoryTemplate';

export default function Tourism({ onGoBack }: { onGoBack?: () => void } = {}) {
  return (
    <ServiceDirectoryTemplate
      serviceKeyParam="tourism"
      canonicalPath="/tourism"
      seoTitle="পুঠিয়া পর্যটন ও দর্শনীয় স্থান"
      seoDescription="ঐতিহাসিক পুঠিয়া রাজবাড়ী, টেরাকোটা মন্দির কমপ্লেক্স, শিব মন্দির ও সকল দর্শনীয় স্থানের বিস্তারিত তথ্য ও ভ্রমণ গাইড।"
    />
  );
}
